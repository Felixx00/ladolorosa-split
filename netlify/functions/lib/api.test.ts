import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BillState, Participant } from '../../../shared/types.ts'
import { issueToken, verifyToken, TOKEN_TTL_MS } from './auth.ts'
import { handleRequest } from './handler.ts'

let dir: string
let env: NodeJS.ProcessEnv

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bill-splitter-test-'))
  env = { APP_PASSWORD: 'secret', BILL_SPLITTER_DATA_FILE: join(dir, 'db.json') }
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function call(
  method: string,
  path: string,
  body?: unknown,
  opts: { token?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  const req = new Request(`http://localhost${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const res = await handleRequest(req, opts.env ?? env)
  const text = await res.text()
  return { status: res.status, data: text ? JSON.parse(text) : null }
}

async function login(): Promise<string> {
  const { status, data } = await call('POST', '/api/auth', { password: 'secret' })
  expect(status).toBe(200)
  return data.token as string
}

describe('auth', () => {
  it('issues a token for the right password and accepts it', async () => {
    const token = await login()
    expect(token).toMatch(/^[\w-]+\.[\w-]+$/)
    const check = await call('GET', '/api/auth', undefined, { token })
    expect(check).toEqual({ status: 200, data: { ok: true } })
  })

  it('rejects a wrong password', async () => {
    const res = await call('POST', '/api/auth', { password: 'nope' })
    expect(res.status).toBe(401)
    expect(res.data.code).toBe('unauthorized')
  })

  it('rejects missing, forged and foreign tokens', async () => {
    expect((await call('GET', '/api/auth')).status).toBe(401)
    expect((await call('GET', '/api/auth', undefined, { token: 'abc.def' })).status).toBe(401)
    const other = issueToken('another-password')
    expect((await call('GET', '/api/auth', undefined, { token: other })).status).toBe(401)
  })

  it('expires tokens after 90 days', () => {
    const now = Date.now()
    const token = issueToken('pw', now)
    expect(verifyToken(token, 'pw', now + TOKEN_TTL_MS - 1000)).toBe(true)
    expect(verifyToken(token, 'pw', now + TOKEN_TTL_MS + 1000)).toBe(false)
  })

  it('answers 503 not_configured without APP_PASSWORD', async () => {
    const res = await call('POST', '/api/auth', { password: 'x' }, { env: { BILL_SPLITTER_DATA_FILE: env.BILL_SPLITTER_DATA_FILE } })
    expect(res.status).toBe(503)
    expect(res.data.code).toBe('not_configured')
  })
})

describe('bills', () => {
  it('needs a token to create a bill', async () => {
    const res = await call('POST', '/api/bills', { title: 'x', items: [] })
    expect(res.status).toBe(401)
    expect(res.data.code).toBe('unauthorized')
  })

  it('runs the full flow', async () => {
    const token = await login()

    // create
    const created = await call(
      'POST',
      '/api/bills',
      {
        title: '  Pizzeria Roma ',
        items: [
          { name: 'Pizza', quantity: 2, unitPriceCents: 1200 },
          { name: 'Beer', quantity: 3, unitPriceCents: 350 },
        ],
      },
      { token },
    )
    expect(created.status).toBe(201)
    const s0 = created.data as BillState
    expect(s0.bill).toMatchObject({ title: 'Pizzeria Roma', currency: 'EUR', extraCents: 0 })
    expect(s0.items.map((i) => [i.name, i.position])).toEqual([['Pizza', 0], ['Beer', 1]])
    const billId = s0.bill.id
    const [pizza, beer] = s0.items

    // get (no token)
    const got = await call('GET', `/api/bills/${billId}`)
    expect(got.status).toBe(200)
    expect(got.data).toEqual(s0)

    // patch
    const patched = await call('PATCH', `/api/bills/${billId}`, { extraCents: 250, currency: 'usd' })
    expect(patched.status).toBe(200)
    expect(patched.data.bill).toMatchObject({ extraCents: 250, currency: 'USD', title: 'Pizzeria Roma' })

    // participants
    const ana = await call('POST', `/api/bills/${billId}/participants`, { name: ' Ana ' })
    expect(ana.status).toBe(201)
    expect(ana.data).toMatchObject({ name: 'Ana', billId })
    const anaAgain = await call('POST', `/api/bills/${billId}/participants`, { name: 'ANA' })
    expect(anaAgain.status).toBe(200)
    expect(anaAgain.data).toEqual(ana.data)
    const ben = await call('POST', `/api/bills/${billId}/participants`, { name: 'Ben' })
    expect(ben.status).toBe(201)
    const a = ana.data as Participant
    const b = ben.data as Participant

    // claims
    const c1 = await call('POST', `/api/bills/${billId}/claims`, { itemId: beer.id, unit: 2, participantId: a.id })
    expect(c1.status).toBe(200)
    expect(c1.data.claims).toHaveLength(1)
    const c1again = await call('POST', `/api/bills/${billId}/claims`, { itemId: beer.id, unit: 2, participantId: a.id })
    expect(c1again.data.claims).toEqual(c1.data.claims)
    await call('POST', `/api/bills/${billId}/claims`, { itemId: beer.id, unit: 0, participantId: b.id })
    await call('POST', `/api/bills/${billId}/claims`, { itemId: pizza.id, unit: 0, participantId: a.id })
    const c4 = await call('POST', `/api/bills/${billId}/claims`, { itemId: pizza.id, unit: 0, participantId: b.id })
    expect(c4.data.claims).toHaveLength(4)

    // unclaim (and again: idempotent)
    const u1 = await call('DELETE', `/api/bills/${billId}/claims`, { itemId: pizza.id, unit: 0, participantId: b.id })
    expect(u1.status).toBe(200)
    expect(u1.data.claims).toHaveLength(3)
    const u2 = await call('DELETE', `/api/bills/${billId}/claims`, { itemId: pizza.id, unit: 0, participantId: b.id })
    expect(u2.data.claims).toHaveLength(3)

    // replace items: beer down to 2 units (drops the claim on unit 2),
    // pizza removed (drops its claim), a new item added first.
    const replaced = await call('PUT', `/api/bills/${billId}/items`, {
      items: [
        { name: 'Water', quantity: 1, unitPriceCents: 200 },
        { id: beer.id, name: 'Beer 33cl', quantity: 2, unitPriceCents: 400 },
      ],
    })
    expect(replaced.status).toBe(200)
    const s1 = replaced.data as BillState
    expect(s1.items.map((i) => [i.name, i.position, i.quantity])).toEqual([
      ['Water', 0, 1],
      ['Beer 33cl', 1, 2],
    ])
    expect(s1.items[1].id).toBe(beer.id)
    expect(s1.claims).toEqual([expect.objectContaining({ itemId: beer.id, unit: 0, participantId: b.id })])

    // unknown item id in the list
    const badReplace = await call('PUT', `/api/bills/${billId}/items`, {
      items: [{ id: crypto.randomUUID(), name: 'X', quantity: 1, unitPriceCents: 1 }],
    })
    expect(badReplace.status).toBe(400)

    // delete participant removes their claims
    const del = await call('DELETE', `/api/bills/${billId}/participants/${b.id}`)
    expect(del.status).toBe(200)
    expect(del.data.participants.map((p: Participant) => p.name)).toEqual(['Ana'])
    expect(del.data.claims).toEqual([])
    const delAgain = await call('DELETE', `/api/bills/${billId}/participants/${b.id}`)
    expect(delAgain.status).toBe(200)

    // the data is really persisted
    const final = await call('GET', `/api/bills/${billId}`)
    expect(final.data).toEqual(del.data)
  })

  it('validates claims against the bill', async () => {
    const token = await login()
    const { data: s } = await call('POST', '/api/bills', { title: 'T', items: [{ name: 'A', quantity: 2, unitPriceCents: 100 }] }, { token })
    const id = s.bill.id
    const { data: p } = await call('POST', `/api/bills/${id}/participants`, { name: 'P' })
    const item = s.items[0]
    const outOfRange = await call('POST', `/api/bills/${id}/claims`, { itemId: item.id, unit: 2, participantId: p.id })
    expect(outOfRange.status).toBe(400)
    expect(outOfRange.data.code).toBe('invalid')
    const foreignItem = await call('POST', `/api/bills/${id}/claims`, { itemId: crypto.randomUUID(), unit: 0, participantId: p.id })
    expect(foreignItem.status).toBe(400)
    const foreignPerson = await call('POST', `/api/bills/${id}/claims`, { itemId: item.id, unit: 0, participantId: crypto.randomUUID() })
    expect(foreignPerson.status).toBe(400)
    const negative = await call('POST', `/api/bills/${id}/claims`, { itemId: item.id, unit: -1, participantId: p.id })
    expect(negative.status).toBe(400)
  })

  it('rejects invalid input with code "invalid"', async () => {
    const token = await login()
    const cases: unknown[] = [
      { title: '', items: [] },
      { title: 'x'.repeat(81), items: [] },
      { title: 'ok', items: [{ name: 'A', quantity: 0, unitPriceCents: 1 }] },
      { title: 'ok', items: [{ name: 'A', quantity: 100, unitPriceCents: 1 }] },
      { title: 'ok', items: [{ name: 'A', quantity: 1.5, unitPriceCents: 1 }] },
      { title: 'ok', items: [{ name: 'A', quantity: 1, unitPriceCents: -1 }] },
      { title: 'ok', items: [{ name: 'A', quantity: 1, unitPriceCents: 10_000_001 }] },
      { title: 'ok', items: [{ name: '', quantity: 1, unitPriceCents: 1 }] },
      { title: 'ok', items: [{ name: 'n'.repeat(81), quantity: 1, unitPriceCents: 1 }] },
      { title: 'ok', currency: 'EURO', items: [] },
      { title: 'ok', extraCents: 10_000_001, items: [] },
      { title: 'ok', items: Array.from({ length: 201 }, () => ({ name: 'A', quantity: 1, unitPriceCents: 1 })) },
      { title: 'ok', items: 'nope' },
      [],
    ]
    for (const body of cases) {
      const res = await call('POST', '/api/bills', body, { token })
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(400)
      expect(res.data.code).toBe('invalid')
    }
    const { data: s } = await call('POST', '/api/bills', { title: 'ok', items: [] }, { token })
    expect((await call('PATCH', `/api/bills/${s.bill.id}`, { title: '   ' })).status).toBe(400)
    expect((await call('PATCH', `/api/bills/${s.bill.id}`, { extraCents: -10_000_001 })).status).toBe(400)
    expect((await call('POST', `/api/bills/${s.bill.id}/participants`, { name: 'x'.repeat(41) })).status).toBe(400)
    expect((await call('POST', `/api/bills/${s.bill.id}/participants`, { name: '' })).status).toBe(400)

    // malformed JSON
    const raw = await handleRequest(
      new Request('http://localhost/api/bills', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: '{nope',
      }),
      env,
    )
    expect(raw.status).toBe(400)
  })

  it('limits participants to 50', async () => {
    const token = await login()
    const { data: s } = await call('POST', '/api/bills', { title: 'Big party', items: [] }, { token })
    for (let i = 0; i < 50; i++) {
      expect((await call('POST', `/api/bills/${s.bill.id}/participants`, { name: `P${i}` })).status).toBe(201)
    }
    const res = await call('POST', `/api/bills/${s.bill.id}/participants`, { name: 'One more' })
    expect(res.status).toBe(400)
    // an existing name still resolves
    expect((await call('POST', `/api/bills/${s.bill.id}/participants`, { name: 'p3' })).status).toBe(200)
  })

  it('answers 404 for unknown bills and routes', async () => {
    const unknown = await call('GET', `/api/bills/${crypto.randomUUID()}`)
    expect(unknown.status).toBe(404)
    expect(unknown.data.code).toBe('not_found')
    expect((await call('GET', '/api/bills/not-a-uuid')).status).toBe(404)
    expect((await call('PATCH', `/api/bills/${crypto.randomUUID()}`, { title: 'x' })).status).toBe(404)
    expect((await call('POST', `/api/bills/${crypto.randomUUID()}/participants`, { name: 'x' })).status).toBe(404)
    expect((await call('GET', '/api/nope')).status).toBe(404)
    expect((await call('DELETE', '/api/bills')).status).toBe(405)
  })
})

describe('storage configuration', () => {
  it('refuses to fall back to a file on Netlify without Supabase', async () => {
    const res = await call('GET', `/api/bills/${crypto.randomUUID()}`, undefined, {
      env: { APP_PASSWORD: 'secret', SITE_ID: 'abc' },
    })
    expect(res.status).toBe(503)
    expect(res.data.code).toBe('not_configured')
  })
})

describe('scan', () => {
  it('needs a token', async () => {
    const res = await call('POST', '/api/scan', { imageBase64: 'AAAA', mimeType: 'image/jpeg' })
    expect(res.status).toBe(401)
  })

  it('answers 503 not_configured without GEMINI_API_KEY', async () => {
    const token = await login()
    const res = await call('POST', '/api/scan', { imageBase64: 'AAAA', mimeType: 'image/jpeg' }, { token })
    expect(res.status).toBe(503)
    expect(res.data.code).toBe('not_configured')
  })

  it('rejects non-images and huge images', async () => {
    const token = await login()
    const scanEnv = { ...env, GEMINI_API_KEY: 'test-key' }
    const pdf = await call('POST', '/api/scan', { imageBase64: 'AAAA', mimeType: 'application/pdf' }, { token, env: scanEnv })
    expect(pdf.status).toBe(400)
    const huge = await call('POST', '/api/scan', { imageBase64: 'A'.repeat(5 * 1024 * 1024 + 4), mimeType: 'image/png' }, { token, env: scanEnv })
    expect(huge.status).toBe(413)
    expect(huge.data.code).toBe('invalid')
  })
})
