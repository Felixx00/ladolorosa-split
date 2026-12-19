import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BillState } from '../../../shared/types.ts'
import { handleRequest } from './handler.ts'
import { publicOrigin } from './import.ts'

const KEY = 'test-import-key-123'
let dir: string
let env: NodeJS.ProcessEnv

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bill-splitter-import-test-'))
  env = { APP_PASSWORD: 'secret', IMPORT_API_KEY: KEY, BILL_SPLITTER_DATA_FILE: join(dir, 'db.json') }
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function post(
  body: unknown,
  opts: { headers?: Record<string, string>; env?: NodeJS.ProcessEnv; origin?: string; raw?: string } = {},
): Promise<{ status: number; data: any }> {
  const headers = opts.headers ?? { Authorization: `Bearer ${KEY}` }
  const req = new Request(`${opts.origin ?? 'http://localhost:5173'}/api/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: opts.raw ?? JSON.stringify(body),
  })
  const res = await handleRequest(req, opts.env ?? env)
  return { status: res.status, data: await res.json() }
}

async function getState(id: string): Promise<BillState> {
  const res = await handleRequest(new Request(`http://localhost/api/bills/${id}`), env)
  expect(res.status).toBe(200)
  return (await res.json()) as BillState
}

const example = {
  title: 'Cal Frare',
  currency: 'EUR',
  items: [
    { name: 'Canelons de la iaia', quantity: 2, unit_price: 12.5, line_total: 25 },
    { name: 'Aigua 1L', quantity: 1, unit_price: 3.2 },
    { name: 'Llobarro a la planxa', quantity: 1, line_total: 76 },
  ],
  extra: 0,
  total: 104.2,
}

describe('POST /api/import auth', () => {
  it('answers 503 not_configured without IMPORT_API_KEY', async () => {
    const res = await post(example, { env: { ...env, IMPORT_API_KEY: '' } })
    expect(res.status).toBe(503)
    expect(res.data.code).toBe('not_configured')
  })

  it('answers 401 without a key or with a wrong one, never echoing it', async () => {
    const none = await post(example, { headers: {} })
    expect(none.status).toBe(401)
    expect(none.data.code).toBe('unauthorized')
    const wrong = await post(example, { headers: { 'X-API-Key': 'nope-guess' } })
    expect(wrong.status).toBe(401)
    expect(JSON.stringify(wrong.data)).not.toContain('nope-guess')
    expect(JSON.stringify(wrong.data)).not.toContain(KEY)
  })

  it('does not accept the browser token or the app password', async () => {
    const res = await post(example, { headers: { Authorization: 'Bearer secret' } })
    expect(res.status).toBe(401)
  })

  it.each([
    ['Authorization', `Bearer ${KEY}`],
    ['X-API-Key', KEY],
    ['Api-Key', KEY],
  ])('accepts the key in %s', async (header, value) => {
    const res = await post(example, { headers: { [header]: value } })
    expect(res.status).toBe(201)
  })
})

describe('POST /api/import body', () => {
  it('creates a readable bill and reports totals in currency units', async () => {
    const res = await post(example)
    expect(res.status).toBe(201)
    expect(res.data).toEqual({
      id: expect.any(String),
      url: `http://localhost:5173/b/${res.data.id}`,
      title: 'Cal Frare',
      currency: 'EUR',
      itemCount: 3,
      itemsTotal: 104.2,
      extra: 0,
      billTotal: 104.2,
      printedTotal: 104.2,
      matchesPrintedTotal: true,
      droppedLines: 0,
    })
    const state = await getState(res.data.id)
    expect(state.bill).toMatchObject({ title: 'Cal Frare', currency: 'EUR', extraCents: 0 })
    expect(state.items.map((i) => [i.name, i.quantity, i.unitPriceCents])).toEqual([
      ['Canelons de la iaia', 2, 1250],
      ['Aigua 1L', 1, 320],
      ['Llobarro a la planxa', 1, 7600],
    ])
    expect(state.participants).toEqual([])
  })

  it('derives the unit price from line_total and defaults title and currency', async () => {
    const res = await post({ items: [{ name: 'Caña', quantity: 3, line_total: 6.6 }] })
    expect(res.status).toBe(201)
    expect(res.data.title).toMatch(/^Cuenta /)
    expect(res.data.currency).toBe('EUR')
    expect(res.data.matchesPrintedTotal).toBeNull()
    expect(res.data.printedTotal).toBeNull()
    const state = await getState(res.data.id)
    expect(state.items[0]).toMatchObject({ name: 'Caña', quantity: 3, unitPriceCents: 220 })
  })

  it('accepts amounts as strings with a comma decimal', async () => {
    const res = await post({
      items: [
        { name: 'Vermut', quantity: '2', unit_price: '3,50' },
        { name: 'Pulpo', unit_price: '1.234,50 €' },
      ],
      extra: '1,5',
      total: '1.243,00',
    })
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ itemsTotal: 1241.5, extra: 1.5, billTotal: 1243, matchesPrintedTotal: true })
    const state = await getState(res.data.id)
    expect(state.items.map((i) => i.unitPriceCents)).toEqual([350, 123450])
  })

  it('drops zero-priced notes and total lines and counts them', async () => {
    const res = await post({
      items: [
        { name: 'Entrecot', quantity: 1, unit_price: 22 },
        { name: '... Poc fet', quantity: 1, unit_price: 0 },
        { name: 'Subtotal', unit_price: 22 },
        { name: '', unit_price: 5 },
        'garbage',
      ],
    })
    expect(res.status).toBe(201)
    expect(res.data.itemCount).toBe(1)
    expect(res.data.droppedLines).toBe(4)
  })

  it('folds a negative line into extra (not counted as dropped)', async () => {
    const res = await post({
      items: [
        { name: 'Menú', quantity: 2, unit_price: 15 },
        { name: 'Descuento', quantity: 1, unit_price: -3 },
      ],
      extra: 2,
      total: 29,
    })
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ itemCount: 1, itemsTotal: 30, extra: -1, billTotal: 29, matchesPrintedTotal: true, droppedLines: 0 })
    expect((await getState(res.data.id)).bill.extraCents).toBe(-100)
  })

  it('reports a total that does not match', async () => {
    const res = await post({ items: [{ name: 'Pizza', unit_price: 10 }], total: 15 })
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ billTotal: 10, printedTotal: 15, matchesPrintedTotal: false })
  })

  it('rejects empty or garbage items with a helpful 400', async () => {
    for (const body of [{ items: [] }, { items: 'x' }, {}, { items: [{ name: 'Nota', unit_price: 0 }, 42] }, []]) {
      const res = await post(body)
      expect(res.status).toBe(400)
      expect(res.data.code).toBe('invalid')
    }
    const res = await post({ items: [] })
    expect(res.data.error).toMatch(/name/)
    expect(res.data.error).toMatch(/unit_price/)
  })

  it('rejects bodies that are not JSON or too large', async () => {
    const bad = await post(null, { raw: '{"items": [' })
    expect(bad.status).toBe(400)
    expect(bad.data.code).toBe('invalid')
    const big = await post(null, { raw: JSON.stringify({ items: [], pad: 'x'.repeat(300 * 1024) }) })
    expect(big.status).toBe(413)
  })

  it('rejects other methods', async () => {
    const res = await handleRequest(new Request('http://localhost/api/import'), env)
    expect(res.status).toBe(405)
  })
})

describe('import links', () => {
  it('uses Netlify URL when set', async () => {
    const res = await post(example, { env: { ...env, URL: 'https://splitter.example.app/' }, origin: 'https://deploy-preview-1--x.netlify.app' })
    expect(res.data.url).toBe(`https://splitter.example.app/b/${res.data.id}`)
  })

  it('falls back to the request origin', async () => {
    const req = new Request('https://friends.example.org/api/import', { method: 'POST' })
    expect(publicOrigin(req, {})).toBe('https://friends.example.org')
    expect(publicOrigin(req, { URL: 'not a url' })).toBe('https://friends.example.org')
    expect(publicOrigin(req, { URL: 'https://site.netlify.app' })).toBe('https://site.netlify.app')
  })
})
