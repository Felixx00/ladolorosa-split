import { describe, expect, it } from 'vitest'
import { HttpError } from './errors.ts'
import { GEMINI_ENDPOINT, interactionText, parseModelJson, sanitizeScan, sanitizeScanDetailed, scanBill } from './scan.ts'

/** A response shaped like the Interactions API (Api-Revision 2026-05-20). */
function interaction(text: string, status = 'completed') {
  return {
    id: 'v1_test',
    object: 'interaction',
    model: 'gemini-3.8-flash',
    status,
    steps: [{ type: 'model_output', content: [{ type: 'text', text }] }],
  }
}

describe('sanitizeScan', () => {
  it('reads "0,800" as a decimal and counts dropped lines', () => {
    const r = sanitizeScanDetailed({
      items: [
        { name: 'Llobarro', quantity: '0,800', line_total: '76,00' },
        { name: 'Total', unit_price: 76 },
        { name: 'Descompte', unit_price: -5 },
        null,
      ],
    })
    expect(r.scan.items).toEqual([{ name: 'Llobarro', quantity: 1, unitPriceCents: 7600 }])
    expect(r.scan.extraCents).toBe(-500)
    expect(r.droppedLines).toBe(2)
  })

  it('treats a by-weight line as one unit at the line total', () => {
    const r = sanitizeScan({
      items: [
        // printed "0.800 x 95.00 = 76.00", sent exactly as printed
        { name: 'Txuleta', quantity: 0.8, unit_price: 95, line_total: 76 },
        // no line total: weight times the price per kilo
        { name: 'Rodaballo', quantity: '1,250', unit_price: 60 },
        // whole quantities are untouched
        { name: 'Agua', quantity: 7, unit_price: 2.2, line_total: 15.4 },
      ],
    })
    expect(r.items).toEqual([
      { name: 'Txuleta', quantity: 1, unitPriceCents: 7600 },
      { name: 'Rodaballo', quantity: 1, unitPriceCents: 7500 },
      { name: 'Agua', quantity: 7, unitPriceCents: 220 },
    ])
  })

  it('converts a clean model answer to cents', () => {
    const r = sanitizeScan({
      title: 'Bar Pepe',
      currency: 'eur',
      items: [
        { name: 'Caña', quantity: 3, unit_price: 2.2, line_total: 6.6 },
        { name: 'Patatas bravas', quantity: 1, unit_price: 5.5 },
      ],
      extra: 0,
      total: 12.1,
    })
    expect(r).toEqual({
      title: 'Bar Pepe',
      currency: 'EUR',
      items: [
        { name: 'Caña', quantity: 3, unitPriceCents: 220 },
        { name: 'Patatas bravas', quantity: 1, unitPriceCents: 550 },
      ],
      extraCents: 0,
      totalCents: 1210,
    })
  })

  it('drops zero-priced note lines and strips leading dots', () => {
    const r = sanitizeScan({
      items: [
        { name: 'Entrecot de vedella', quantity: 2, unit_price: 25.5, line_total: 51 },
        { name: '... Poc fet', quantity: 2, unit_price: 0 },
        { name: '... Punt', quantity: 1 },
        { name: '... Salsa roquefort', quantity: 1, unit_price: 2, line_total: 2 },
      ],
    })
    expect(r.items).toEqual([
      { name: 'Entrecot de vedella', quantity: 2, unitPriceCents: 2550 },
      { name: 'Salsa roquefort', quantity: 1, unitPriceCents: 200 },
    ])
  })

  it('derives the unit price from the line total', () => {
    const r = sanitizeScan({
      items: [
        { name: 'Wine', quantity: 2, unit_price: 0, line_total: 30 },
        // model copied the line total into unit_price
        { name: 'Coffee', quantity: 4, unit_price: 6, line_total: 6 },
      ],
      extra: 0,
    })
    expect(r.items).toEqual([
      { name: 'Wine', quantity: 2, unitPriceCents: 1500 },
      { name: 'Coffee', quantity: 4, unitPriceCents: 150 },
    ])
  })

  it('drops garbage, clamps limits and folds discounts into extra', () => {
    const r = sanitizeScan({
      title: '   ',
      currency: '€',
      items: [
        { name: '', quantity: 1, unit_price: 3 },
        { name: '---', quantity: 1, unit_price: 3 },
        { name: 'TOTAL', quantity: 1, unit_price: 99 },
        { name: 'Subtotal', quantity: 1, unit_price: 90 },
        { name: 'Steak', quantity: 0, unit_price: '24,90' },
        { name: 'Lobster', quantity: 500, unit_price: 1e9 },
        { name: 'Discount', quantity: 1, unit_price: -5 },
        { name: 'x'.repeat(200), quantity: 1, unit_price: 1 },
        { name: 'No price', quantity: 1 },
        'nonsense',
        null,
      ],
      extra: 10.5,
      total: -3,
    })
    expect(r.title).toBeNull()
    expect(r.currency).toBe('EUR')
    expect(r.items).toEqual([
      { name: 'Steak', quantity: 1, unitPriceCents: 2490 },
      { name: 'Lobster', quantity: 99, unitPriceCents: 10_000_000 },
      { name: 'x'.repeat(80), quantity: 1, unitPriceCents: 100 },
    ])
    expect(r.extraCents).toBe(1050 - 500)
    expect(r.totalCents).toBeNull()
  })

  it('survives a completely wrong shape', () => {
    expect(sanitizeScan('hello')).toEqual({ title: null, currency: null, items: [], extraCents: 0, totalCents: null })
    expect(sanitizeScan({ items: 'x', extra: 'abc', currency: 'euros' }).currency).toBeNull()
  })

  it('caps the number of items at 200', () => {
    const items = Array.from({ length: 250 }, (_, i) => ({ name: `Item ${i}`, quantity: 1, unit_price: 1 }))
    expect(sanitizeScan({ items, extra: 0 }).items).toHaveLength(200)
  })
})

describe('model output parsing', () => {
  it('reads text from model_output steps', () => {
    expect(interactionText(interaction('{"a":1}'))).toBe('{"a":1}')
  })

  it('fails clearly on unfinished interactions', () => {
    expect(() => interactionText(interaction('{}', 'failed'))).toThrow(HttpError)
  })

  it('tolerates code fences and chatter', () => {
    expect(parseModelJson('```json\n{"items":[]}\n```')).toEqual({ items: [] })
    expect(parseModelJson('Here you go: {"items":[]} hope it helps')).toEqual({ items: [] })
    expect(() => parseModelJson('no json here')).toThrow(HttpError)
  })
})

describe('scanBill', () => {
  const input = { imageBase64: 'AAAA', mimeType: 'image/jpeg' }

  it('calls Gemini and sanitizes the answer', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const fakeFetch = (async (url: string, init: RequestInit) => {
      seen = { url, init }
      const answer = { title: 'Trattoria', currency: 'EUR', items: [{ name: 'Pasta', quantity: 2, unit_price: 11 }], extra: 1.5, total: 23.5 }
      return new Response(JSON.stringify(interaction(JSON.stringify(answer))), { status: 200 })
    }) as unknown as typeof fetch

    const r = await scanBill(input, { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'my-model' }, fakeFetch)
    expect(r).toEqual({
      title: 'Trattoria',
      currency: 'EUR',
      items: [{ name: 'Pasta', quantity: 2, unitPriceCents: 1100 }],
      extraCents: 150,
      totalCents: 2350,
    })
    expect(seen!.url).toBe(GEMINI_ENDPOINT)
    const headers = seen!.init.headers as Record<string, string>
    expect(headers['x-goog-api-key']).toBe('k')
    const body = JSON.parse(String(seen!.init.body))
    expect(body.model).toBe('my-model')
    expect(body.input[1]).toEqual({ type: 'image', data: 'AAAA', mime_type: 'image/jpeg' })
    expect(body.response_format).toMatchObject({ type: 'text', mime_type: 'application/json' })
  })

  it('maps upstream failures to 502 scan_failed', async () => {
    const failing = (async () => new Response('{"error":{"code":429}}', { status: 429 })) as unknown as typeof fetch
    await expect(scanBill(input, { GEMINI_API_KEY: 'k' }, failing, 0)).rejects.toMatchObject({ status: 502, code: 'scan_failed' })
    const offline = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    await expect(scanBill(input, { GEMINI_API_KEY: 'k' }, offline)).rejects.toMatchObject({ status: 502, code: 'scan_failed' })
  })

  it('moves to the next model, then retries, while models are busy', async () => {
    const tried: string[] = []
    const flaky = (async (_url: string, init: RequestInit) => {
      tried.push(JSON.parse(String(init.body)).model)
      // Busy for the whole first round (a, b), then "a" answers on the retry.
      if (tried.length < 3) return new Response('{"error":{"code":"service_unavailable"}}', { status: 503 })
      return new Response(JSON.stringify(interaction(JSON.stringify({ items: [{ name: 'Tea', quantity: 1, unit_price: 2 }] }))), { status: 200 })
    }) as unknown as typeof fetch
    const r = await scanBill(input, { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'a, b' }, flaky, 0)
    expect(tried).toEqual(['a', 'b', 'a'])
    expect(r.items).toEqual([{ name: 'Tea', quantity: 1, unitPriceCents: 200 }])
  })

  it('is not_configured without a key', async () => {
    await expect(scanBill(input, {})).rejects.toMatchObject({ status: 503, code: 'not_configured' })
  })
})
