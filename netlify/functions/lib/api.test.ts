import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BillState, Claim, Participant } from '../../../shared/types.ts'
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

    // claims: each person saves their whole selection in one call
    const claimsPath = (pid: string) => `/api/bills/${billId}/participants/${pid}/claims`
    const row = (c: Claim) => [c.itemId, c.participantId, c.numerator, c.denominator]
    const c1 = await call('PUT', claimsPath(a.id), {
      claims: [
        { itemId: beer.id, numerator: 2, denominator: 1 },
        { itemId: pizza.id, numerator: 2, denominator: 4 },
      ],
    })
    expect(c1.status).toBe(200)
    // stored in lowest terms, ordered by item position
    expect(c1.data.claims).toEqual([
      { id: expect.any(String), itemId: pizza.id, participantId: a.id, numerator: 1, denominator: 2 },
      { id: expect.any(String), itemId: beer.id, participantId: a.id, numerator: 2, denominator: 1 },
    ])
    // Ben on the same lines with other fractions. Line sums are not validated:
    // beer 2 + 2 = 4 > 3 is accepted (over-claimed on purpose).
    const c2 = await call('PUT', claimsPath(b.id), {
      claims: [
        { itemId: beer.id, numerator: 2, denominator: 1 },
        { itemId: pizza.id, numerator: 4, denominator: 3 },
      ],
    })
    expect(c2.status).toBe(200)
    expect(c2.data.claims.map(row)).toEqual([
      [pizza.id, a.id, 1, 2],
      [pizza.id, b.id, 4, 3],
      [beer.id, a.id, 2, 1],
      [beer.id, b.id, 2, 1],
    ])
    // replacing Ana's selection leaves Ben's untouched
    const c3 = await call('PUT', claimsPath(a.id), { claims: [{ itemId: beer.id, numerator: 3, denominator: 3 }] })
    expect(c3.status).toBe(200)
    expect(c3.data.claims.map(row)).toEqual([
      [pizza.id, b.id, 4, 3],
      [beer.id, a.id, 1, 1],
      [beer.id, b.id, 2, 1],
    ])
    // an empty list clears them (and again: idempotent)
    const cleared = await call('PUT', claimsPath(a.id), { claims: [] })
    expect(cleared.status).toBe(200)
    expect(cleared.data.claims.map(row)).toEqual([
      [pizza.id, b.id, 4, 3],
      [beer.id, b.id, 2, 1],
    ])
    expect((await call('PUT', claimsPath(a.id), { claims: [] })).data).toEqual(cleared.data)
    // Ana: one whole beer and half a pizza
    await call('PUT', claimsPath(a.id), {
      claims: [
        { itemId: beer.id, numerator: 1, denominator: 1 },
        { itemId: pizza.id, numerator: 1, denominator: 2 },
      ],
    })

    // replace items: beer down to 1 unit (drops Ben's 2/1 that no longer fits,
    // keeps Ana's 1/1), pizza removed (drops its claims), a new item added first.
    const replaced = await call('PUT', `/api/bills/${billId}/items`, {
      items: [
        { name: 'Water', quantity: 1, unitPriceCents: 200 },
        { id: beer.id, name: 'Beer 33cl', quantity: 1, unitPriceCents: 400 },
      ],
    })
    expect(replaced.status).toBe(200)
    const s1 = replaced.data as BillState
    expect(s1.items.map((i) => [i.name, i.position, i.quantity])).toEqual([
      ['Water', 0, 1],
      ['Beer 33cl', 1, 1],
    ])
    expect(s1.items[1].id).toBe(beer.id)
    expect(s1.claims.map(row)).toEqual([[beer.id, a.id, 1, 1]])

    // Ben takes a third of the beer (deleting Ben below removes it)
    const ben3 = await call('PUT', claimsPath(b.id), { claims: [{ itemId: beer.id, numerator: 1, denominator: 3 }] })
    expect(ben3.data.claims.map(row)).toEqual([
      [beer.id, a.id, 1, 1],
      [beer.id, b.id, 1, 3],
    ])

    // unknown item id in the list
    const badReplace = await call('PUT', `/api/bills/${billId}/items`, {
      items: [{ id: crypto.randomUUID(), name: 'X', quantity: 1, unitPriceCents: 1 }],
    })
    expect(badReplace.status).toBe(400)

    // delete participant removes their claims
    const del = await call('DELETE', `/api/bills/${billId}/participants/${b.id}`)
    expect(del.status).toBe(200)
    expect(del.data.participants.map((p: Participant) => p.name)).toEqual(['Ana'])
    expect(del.data.claims.map(row)).toEqual([[beer.id, a.id, 1, 1]])
    const delAgain = await call('DELETE', `/api/bills/${billId}/participants/${b.id}`)
    expect(delAgain.status).toBe(200)

    // the data is really persisted
    const final = await call('GET', `/api/bills/${billId}`)
    expect(final.data).toEqual(del.data)
  })

  it('validates saved claims against the bill', async () => {
    const token = await login()
    const { data: s } = await call(
      'POST',
      '/api/bills',
      {
        title: 'T',
        items: [
          { name: 'A', quantity: 2, unitPriceCents: 100 },
          { name: 'B', quantity: 1, unitPriceCents: 100 },
        ],
      },
      { token },
    )
    const id = s.bill.id
    const [itemA, itemB] = s.items
    const { data: p } = await call('POST', `/api/bills/${id}/participants`, { name: 'P' })
    const path = `/api/bills/${id}/participants/${p.id}/claims`
    const portion = (numerator: unknown, denominator: unknown, itemId: unknown = itemA.id) => ({
      claims: [{ itemId, numerator, denominator }],
    })
    const half = (itemId: string) => ({ itemId, numerator: 1, denominator: 2 })

    const bad: [string, unknown, RegExp][] = [
      ['body not an object', [], /debe ser un objeto JSON/],
      ['claims missing', {}, /^claims: debe ser una lista$/],
      ['claims not a list', { claims: 'x' }, /^claims: debe ser una lista$/],
      ['entry not an object', { claims: [1] }, /^claims\[0\]: debe ser un objeto JSON$/],
      ['itemId not a uuid', portion(1, 1, 'abc'), /^claims\[0\]\.itemId: debe ser un UUID$/],
      ['foreign item', portion(1, 1, crypto.randomUUID()), /^claims\[0\]: el artículo no pertenece a esta cuenta$/],
      ['repeated item', { claims: [half(itemA.id), half(itemA.id)] }, /^claims\[1\]: el artículo aparece dos veces$/],
      ['numerator 0', portion(0, 1), /^claims\[0\]\.numerator: debe estar entre 1 y \d+$/],
      ['negative numerator', portion(-1, 2), /numerator: debe estar entre 1 y/],
      ['fractional numerator', portion(1.5, 2), /^claims\[0\]\.numerator: debe ser un número entero$/],
      ['string numerator', portion('1', 2), /numerator: debe ser un número entero/],
      ['denominator 0', portion(1, 0), /^claims\[0\]\.denominator: debe estar entre 1 y 30$/],
      ['denominator 31', portion(1, 31), /denominator: debe estar entre 1 y 30/],
      ['denominator missing', portion(1, undefined), /denominator: debe ser un número entero/],
      ['more than the quantity', portion(3, 1), /^claims\[0\]: 3 es más de lo que hay de «A» \(2\)$/],
      ['just over the quantity', portion(7, 3), /^claims\[0\]: 7\/3 es más de lo que hay de «A» \(2\)$/],
      [
        'over on the second line',
        { claims: [half(itemA.id), { itemId: itemB.id, numerator: 3, denominator: 2 }] },
        /^claims\[1\]: 3\/2 es más de lo que hay de «B» \(1\)$/,
      ],
    ]
    for (const [label, body, message] of bad) {
      const res = await call('PUT', path, body)
      expect(res.status, label).toBe(400)
      expect(res.data.code, label).toBe('invalid')
      expect(res.data.error, label).toMatch(message)
    }
    // none of the failed calls saved anything
    expect((await call('GET', `/api/bills/${id}`)).data.claims).toEqual([])

    // exactly the quantity is fine, also as an unreduced fraction (60/30 = 2)
    const full = await call('PUT', path, portion(60, 30))
    expect(full.status).toBe(200)
    expect(full.data.claims).toEqual([expect.objectContaining({ itemId: itemA.id, numerator: 2, denominator: 1 })])
    // uppercase ids are accepted
    const upper = await call('PUT', `/api/bills/${id}/participants/${p.id.toUpperCase()}/claims`, portion(1, 1, itemB.id.toUpperCase()))
    expect(upper.status).toBe(200)
    expect(upper.data.claims).toEqual([expect.objectContaining({ itemId: itemB.id, participantId: p.id })])

    // wrong participant: unknown, from another bill, or not a uuid
    const { data: other } = await call('POST', '/api/bills', { title: 'Other', items: [] }, { token })
    const { data: stranger } = await call('POST', `/api/bills/${other.bill.id}/participants`, { name: 'S' })
    for (const pid of [crypto.randomUUID(), stranger.id, 'nobody']) {
      const res = await call('PUT', `/api/bills/${id}/participants/${pid}/claims`, portion(1, 1))
      expect(res.status, pid).toBe(400)
      expect(res.data).toEqual({ error: 'La persona no pertenece a esta cuenta', code: 'invalid' })
    }

    // unknown bill
    const missing = await call('PUT', `/api/bills/${crypto.randomUUID()}/participants/${p.id}/claims`, { claims: [] })
    expect(missing.status).toBe(404)
    expect(missing.data.code).toBe('not_found')

    // the old per-tap endpoints are gone; other methods on the new route are not allowed
    const old = { itemId: itemA.id, unit: 0, participantId: p.id }
    expect((await call('POST', `/api/bills/${id}/claims`, old)).status).toBe(404)
    expect((await call('DELETE', `/api/bills/${id}/claims`, old)).status).toBe(404)
    const wrongMethod = await call('POST', path, portion(1, 1))
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.data.code).toBe('method_not_allowed')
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

describe('old dev data files', () => {
  it('drops claims in the old unit shape instead of crashing', async () => {
    const billId = crypto.randomUUID()
    const itemId = crypto.randomUUID()
    const personId = crypto.randomUUID()
    const goodClaimId = crypto.randomUUID()
    const file = join(dir, 'old-db.json')
    await writeFile(
      file,
      JSON.stringify({
        bills: [{ id: billId, title: 'Old', currency: 'EUR', extraCents: 0, createdAt: new Date().toISOString() }],
        items: [{ id: itemId, billId, name: 'Pizza', quantity: 2, unitPriceCents: 1000, position: 0 }],
        participants: [{ id: personId, billId, name: 'Ana' }],
        claims: [
          { id: crypto.randomUUID(), itemId, unit: 0, participantId: personId },
          { id: crypto.randomUUID(), itemId, unit: 1, participantId: personId },
          { id: goodClaimId, itemId, participantId: personId, numerator: 1, denominator: 2 },
        ],
      }),
      'utf8',
    )
    const oldEnv = { ...env, BILL_SPLITTER_DATA_FILE: file }
    const got = await call('GET', `/api/bills/${billId}`, undefined, { env: oldEnv })
    expect(got.status).toBe(200)
    expect(got.data.claims).toEqual([{ id: goodClaimId, itemId, participantId: personId, numerator: 1, denominator: 2 }])
    // and it can be written to again
    const saved = await call(
      'PUT',
      `/api/bills/${billId}/participants/${personId}/claims`,
      { claims: [{ itemId, numerator: 2, denominator: 1 }] },
      { env: oldEnv },
    )
    expect(saved.status).toBe(200)
    expect(saved.data.claims).toEqual([expect.objectContaining({ itemId, numerator: 2, denominator: 1 })])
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
