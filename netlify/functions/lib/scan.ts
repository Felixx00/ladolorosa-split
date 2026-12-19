import type { ItemInput, ScanInput, ScanResult } from '../../../shared/types.ts'
import { HttpError, invalid, notConfigured } from './errors.ts'
import { LIMITS, requireObject } from './validate.ts'

/**
 * Gemini, via the Interactions API (the REST interface Google recommends for
 * new projects since 2026; generateContent is legacy). Checked against
 * https://aistudio.google.com/api-reference/interactions-api/create-interaction
 * and https://aistudio.google.com/docs/structured-output in Nov 2026.
 * gemini-3.8-flash: stable, free tier, image input, structured output.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'
/** Tried in order: the next one is used when a model is overloaded or out of quota. */
export const DEFAULT_GEMINI_MODELS = [DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
/** The model answered "busy" (429/500/503), so trying another model makes sense. */
class UpstreamBusy extends HttpError {}
const MAX_ROUNDS = 4
const RETRY_PAUSE_MS = 1500
const RETRY_BUDGET_MS = 20_000
export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'
/** Opts into the `steps` response schema and the typed `response_format`. */
export const GEMINI_API_REVISION = '2026-05-20'
/** Netlify's synchronous functions stop at 30 s; leave room for the rest. */
const UPSTREAM_TIMEOUT_MS = 25_000

/** About 5 MB of base64 (~3.7 MB image). */
export const MAX_IMAGE_BASE64_CHARS = 5 * 1024 * 1024
export const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'] as const

type FetchFn = typeof fetch

export function validateScanInput(body: unknown): ScanInput {
  const o = requireObject(body)
  if (typeof o.mimeType !== 'string') throw invalid('mimeType: debe ser un texto')
  const mimeType = o.mimeType.trim().toLowerCase().replace('image/jpg', 'image/jpeg')
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType)) {
    throw invalid(`Tipo de imagen no compatible: «${o.mimeType}». Usa JPEG, PNG, WebP o HEIC.`)
  }
  if (typeof o.imageBase64 !== 'string') throw invalid('imageBase64: debe ser un texto')
  // Tolerate a data URL prefix and line breaks even though the contract says plain base64.
  const imageBase64 = o.imageBase64.replace(/^data:[^,]*,/, '').replace(/\s+/g, '')
  if (imageBase64.length === 0) throw invalid('imageBase64: está vacío')
  if (imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
    throw new HttpError(413, 'invalid', 'La imagen es demasiado grande (máximo unos 3,5 MB). Prueba con una foto más pequeña.')
  }
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(imageBase64)) throw invalid('imageBase64: no es base64 válido')
  return { imageBase64, mimeType }
}

// ---------- What we ask the model for ----------

const PROMPT = `You read photos of restaurant bills / receipts and extract them as JSON.

Rules:
- One entry in "items" per line on the bill that is something ordered (food, drinks, cover charge per person, etc.).
- "quantity": the number of units on that line (integer, 1 if not printed).
- "unit_price": the price of ONE unit, as a decimal number in the bill's currency (e.g. 12.5 for "12,50").
- "line_total": the total printed for the line (quantity x unit price). Omit it if not printed. If the bill only prints the line total, still fill "unit_price" with line_total / quantity.
- Do NOT include subtotal, total, tax/VAT summary, payment, change, or tip lines as items.
- "extra": tax, tip or service charge that is NOT already included in the item prices, minus any discounts, as a decimal number. Use 0 when prices already include tax (common in Europe) and there is no tip, service charge or discount.
- "total": the grand total printed on the bill. Omit it if not readable.
- "currency": ISO 4217 code (EUR, USD, GBP, ...). Omit it if unknown.
- "title": the restaurant name. Omit it if not visible.
- Keep item names short and as printed (fix obvious OCR errors, no prices in names).
- If the image is not a bill, return an empty "items" list.`

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Restaurant name' },
    currency: { type: 'string', description: 'ISO 4217 code' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          quantity: { type: 'integer' },
          unit_price: { type: 'number', description: 'Price of one unit' },
          line_total: { type: 'number', description: 'Printed line total' },
        },
        required: ['name', 'quantity', 'unit_price'],
      },
    },
    extra: { type: 'number', description: 'Tax/tip/service not in item prices, minus discounts' },
    total: { type: 'number', description: 'Grand total printed on the bill' },
  },
  required: ['items', 'extra'],
} as const

// ---------- Sanitizing whatever comes back ----------

const CURRENCY_SYMBOLS: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP', '¥': 'JPY', '₹': 'INR' }
const NOT_AN_ITEM = /^(sub\s*-?\s*)?total\b|^importe\s+total|^total\s+a\s+pagar|^(cambio|change|efectivo|cash|tarjeta|card)\b/i

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    // "12,50" / "1.234,50" / "€ 12.50"
    let s = value.replace(/[^\d.,-]/g, '')
    // "0,800" (a weight) is a decimal, not eight hundred.
    if (/,\d{1,2}$/.test(s) || /^-?0,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
    else s = s.replace(/,/g, '')
    const n = Number.parseFloat(s)
    return Number.isFinite(n) ? n : null
  }
  return null
}

const toCents = (major: number) => Math.round(major * 100)
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  // Stripping control characters is the point here.
  // oxlint-disable-next-line no-control-regex
  const s = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!/[\p{L}\p{N}]/u.test(s)) return null
  return [...s].slice(0, max).join('').trim() || null
}

function cleanCurrency(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const s = value.trim()
  if (CURRENCY_SYMBOLS[s]) return CURRENCY_SYMBOLS[s]
  const up = s.toUpperCase()
  return /^[A-Z]{3}$/.test(up) ? up : null
}

/** Turn raw model JSON (untrusted) into a ScanResult that passes API validation. */
export function sanitizeScan(raw: unknown): ScanResult {
  return sanitizeScanDetailed(raw).scan
}

/**
 * sanitizeScan plus how many input lines were discarded (unreadable, zero-priced
 * notes, subtotal/total lines, over the item limit). Negative lines folded into
 * extraCents count as used, not dropped.
 */
export function sanitizeScanDetailed(raw: unknown): { scan: ScanResult; droppedLines: number } {
  const o = (typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const items: ItemInput[] = []
  let discountCents = 0
  let droppedLines = 0

  for (const entry of Array.isArray(o.items) ? o.items : []) {
    if (items.length >= LIMITS.maxItems || typeof entry !== 'object' || entry === null) {
      droppedLines++
      continue
    }
    const e = entry as Record<string, unknown>
    // Receipts print modifiers as "... Salsa roquefort": drop the leading dots.
    const name = cleanText(e.name, LIMITS.itemNameMax)?.replace(/^[.…\s]+/, '')
    if (!name || NOT_AN_ITEM.test(name)) {
      droppedLines++
      continue
    }

    // In a quantity, a single separator is always a decimal mark ("1,250" kg), never thousands.
    const rawQuantity =
      typeof e.quantity === 'string' && /^\s*\d+[.,]\d+\s*$/.test(e.quantity)
        ? Number(e.quantity.trim().replace(',', '.'))
        : toNumber(e.quantity)
    let quantity = rawQuantity === null || rawQuantity < 1 ? 1 : Math.round(rawQuantity)
    quantity = clamp(quantity, LIMITS.quantityMin, LIMITS.quantityMax)

    const unit = toNumber(e.unit_price ?? e.unitPrice)
    const lineTotal = toNumber(e.line_total ?? e.lineTotal)
    // Sold by weight ("0.800 x 95.00 = 76.00"): one unit that costs the line total.
    const byWeight = rawQuantity !== null && rawQuantity > 0 && Math.abs(rawQuantity - Math.round(rawQuantity)) > 0.001
    let unitCents: number | null = null
    if (byWeight) {
      quantity = 1
      if (lineTotal !== null && lineTotal !== 0) unitCents = toCents(lineTotal)
      else if (unit !== null) unitCents = Math.round(toCents(unit) * rawQuantity)
    } else if (lineTotal !== null && lineTotal !== 0 && (unit === null || unit === 0)) {
      unitCents = Math.round(toCents(lineTotal) / quantity)
    } else if (unit !== null) {
      unitCents = toCents(unit)
      // Model put the line total in unit_price: prefer the printed line total.
      if (lineTotal !== null && quantity > 1 && Math.abs(toCents(unit) - toCents(lineTotal)) <= 1) {
        unitCents = Math.round(toCents(lineTotal) / quantity)
      }
    } else if (lineTotal !== null) {
      unitCents = Math.round(toCents(lineTotal) / quantity)
    }
    // No price or a zero price: a kitchen note ("... Poc fet"), nothing to split.
    if (unitCents === null || unitCents === 0) {
      droppedLines++
      continue
    }
    if (unitCents < 0) {
      // A discount line: fold it into extraCents instead of an item.
      discountCents += unitCents * quantity
      continue
    }
    items.push({ name, quantity, unitPriceCents: clamp(unitCents, 0, LIMITS.unitPriceMax) })
  }

  const extra = toNumber(o.extra ?? o.extraCents)
  const extraCents = clamp((extra === null ? 0 : toCents(extra)) + discountCents, -LIMITS.extraAbsMax, LIMITS.extraAbsMax)

  const total = toNumber(o.total ?? o.totalCents)
  const totalCents = total !== null && total > 0 && toCents(total) <= LIMITS.unitPriceMax * 10 ? toCents(total) : null

  const scan: ScanResult = {
    title: cleanText(o.title, LIMITS.titleMax),
    currency: cleanCurrency(o.currency),
    items,
    extraCents,
    totalCents,
  }
  return { scan, droppedLines }
}

/** Parse model text that should be JSON (tolerates ```json fences). */
export function parseModelJson(text: string): unknown {
  const stripped = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  try {
    return JSON.parse(stripped)
  } catch {
    const start = stripped.indexOf('{')
    const end = stripped.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(stripped.slice(start, end + 1))
      } catch {
        // fall through
      }
    }
    throw new HttpError(502, 'scan_failed', 'La IA ha devuelto algo que no se puede leer. Prueba otra vez o añade los artículos a mano.')
  }
}

/** Extract the generated text from an Interactions API response. */
export function interactionText(body: unknown): string {
  const b = (body ?? {}) as {
    status?: string
    steps?: { type?: string; content?: { type?: string; text?: string }[] }[]
    outputs?: { type?: string; text?: string }[]
    output_text?: string
  }
  if (b.status && b.status !== 'completed') {
    throw new HttpError(502, 'scan_failed', `La IA no ha terminado de leer la cuenta (estado: ${b.status}). Prueba otra vez o añade los artículos a mano.`)
  }
  const parts: string[] = []
  for (const step of b.steps ?? []) {
    if (step.type !== 'model_output') continue
    for (const c of step.content ?? []) if (c.type === 'text' && typeof c.text === 'string') parts.push(c.text)
  }
  // Legacy schema (before Api-Revision 2026-05-20), just in case.
  if (parts.length === 0) {
    for (const o of b.outputs ?? []) if (o.type === 'text' && typeof o.text === 'string') parts.push(o.text)
  }
  if (parts.length === 0 && typeof b.output_text === 'string') parts.push(b.output_text)
  if (parts.length === 0) throw new HttpError(502, 'scan_failed', 'La IA no ha devuelto nada. Prueba otra vez o añade los artículos a mano.')
  return parts.join('')
}

async function callGemini(input: ScanInput, apiKey: string, model: string, fetchFn: FetchFn): Promise<unknown> {
  let res: Response
  try {
    res = await fetchFn(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'Api-Revision': GEMINI_API_REVISION,
      },
      body: JSON.stringify({
        model,
        store: false,
        input: [
          { type: 'text', text: PROMPT },
          { type: 'image', data: input.imageBase64, mime_type: input.mimeType },
        ],
        response_format: { type: 'text', mime_type: 'application/json', schema: RESPONSE_SCHEMA },
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    throw new HttpError(
      502,
      'scan_failed',
      timedOut
        ? 'La IA ha tardado demasiado en leer la cuenta. Prueba otra vez o añade los artículos a mano.'
        : 'No se pudo conectar con el servicio de IA. Prueba otra vez o añade los artículos a mano.',
    )
  }
  const bodyText = await res.text()
  if (!res.ok) {
    console.error(`[scan] Gemini HTTP ${res.status}: ${bodyText.slice(0, 500)}`)
    const msg =
      res.status === 429
        ? 'Se ha agotado la cuota gratuita de la IA por ahora. Prueba dentro de un minuto o añade los artículos a mano.'
        : res.status === 503
          ? 'El servicio gratuito de IA está saturado ahora mismo. Prueba en un momento o añade los artículos a mano.'
          : `El servicio de IA ha devuelto un error (HTTP ${res.status}). Añade los artículos a mano.`
    // Overloaded or out of quota: another model may still answer.
    if (res.status === 429 || res.status === 500 || res.status === 503) throw new UpstreamBusy(502, 'scan_failed', msg)
    throw new HttpError(502, 'scan_failed', msg)
  }
  let body: unknown
  try {
    body = JSON.parse(bodyText)
  } catch {
    throw new HttpError(502, 'scan_failed', 'El servicio de IA ha devuelto una respuesta ilegible. Prueba otra vez o añade los artículos a mano.')
  }
  return parseModelJson(interactionText(body))
}

export async function scanBill(
  input: ScanInput,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: FetchFn = fetch,
  retryPauseMs: number = RETRY_PAUSE_MS,
): Promise<ScanResult> {
  const apiKey = env.GEMINI_API_KEY?.trim()
  if (!apiKey) throw notConfigured('El escaneo de cuentas no está configurado (falta GEMINI_API_KEY)')
  // GEMINI_MODEL may be one model or a comma-separated list, tried in order.
  const configured = (env.GEMINI_MODEL ?? '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean)
  const models = configured.length > 0 ? configured : DEFAULT_GEMINI_MODELS
  // Free-tier models are often briefly overloaded: go through the list a few
  // times with a short pause, while staying inside the function time limit.
  const deadline = Date.now() + RETRY_BUDGET_MS
  let busy: UpstreamBusy | undefined
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (round > 0) {
      const pause = retryPauseMs * round
      if (Date.now() + pause >= deadline) break
      await new Promise((resolve) => setTimeout(resolve, pause))
    }
    for (const model of models) {
      try {
        return sanitizeScan(await callGemini(input, apiKey, model, fetchFn))
      } catch (err) {
        if (!(err instanceof UpstreamBusy)) throw err
        busy = err
      }
      if (Date.now() >= deadline) break
    }
  }
  throw busy ?? new HttpError(502, 'scan_failed', 'No hay ningún modelo de IA configurado. Añade los artículos a mano.')
}
