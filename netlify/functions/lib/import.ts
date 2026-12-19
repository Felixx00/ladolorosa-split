import { safeEqual } from './auth.ts'
import { HttpError, invalid, notConfigured, unauthorized } from './errors.ts'
import { getStore } from './get-store.ts'
import { sanitizeScanDetailed } from './scan.ts'
import { LIMITS, createBillInput } from './validate.ts'

/**
 * POST /api/import: an external AI agent (e.g. Instinct over WhatsApp) reads a
 * bill photo itself and sends the items here as loose JSON in currency units.
 * The cleaning rules are the same as for the photo scan (sanitizeScan).
 * Messages are in English: the reader is an AI agent. Instructions for agents
 * live in public/llms.txt.
 */

type Env = NodeJS.ProcessEnv

/** Plenty for 200 items; the photo scan is the only big body in this API. */
export const MAX_IMPORT_BODY_CHARS = 256 * 1024

export interface ImportResponse {
  id: string
  url: string
  title: string
  currency: string
  itemCount: number
  /** Amounts in currency units, 2 decimals */
  itemsTotal: number
  extra: number
  billTotal: number
  printedTotal: number | null
  /** null when no printed total was sent */
  matchesPrintedTotal: boolean | null
  /** Input lines discarded (unreadable, zero-priced notes, subtotal lines) */
  droppedLines: number
}

/** The key from `Authorization: Bearer`, `X-API-Key` or `Api-Key` (all present ones are candidates). */
function presentedKeys(req: Request): string[] {
  const keys: string[] = []
  const auth = req.headers.get('authorization')
  const m = auth ? /^Bearer\s+(\S+)\s*$/i.exec(auth.trim()) : null
  if (m) keys.push(m[1])
  for (const name of ['x-api-key', 'api-key']) {
    const value = req.headers.get(name)?.trim()
    if (value) keys.push(value)
  }
  return keys
}

/** 503 without IMPORT_API_KEY, 401 unless one of the accepted headers carries it. Never echoes the key. */
export function requireImportKey(req: Request, env: Env): void {
  const expected = env.IMPORT_API_KEY?.trim()
  if (!expected) throw notConfigured('Importing bills is not enabled on this server (IMPORT_API_KEY is not set)')
  const keys = presentedKeys(req)
  if (keys.length === 0) {
    throw unauthorized('Missing API key. Send it as "Authorization: Bearer <key>", "X-API-Key: <key>" or "Api-Key: <key>".')
  }
  // Check every candidate (no early exit) so timing does not depend on which header matched.
  let ok = false
  for (const k of keys) ok = safeEqual(k, expected) || ok
  if (!ok) throw unauthorized('Wrong API key')
}

/**
 * Origin of the links we hand out: Netlify's `URL` (the site's main address)
 * when set, else the origin the request came in on.
 */
export function publicOrigin(req: Request, env: Env): string {
  const configured = env.URL?.trim()
  if (configured) {
    try {
      const u = new URL(configured)
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin
    } catch {
      // fall through to the request origin
    }
  }
  return new URL(req.url).origin
}

async function readImportJson(req: Request): Promise<unknown> {
  const text = await req.text()
  if (text.length > MAX_IMPORT_BODY_CHARS) throw new HttpError(413, 'invalid', 'Request body is too large')
  if (!text.trim()) throw invalid('Request body must be JSON')
  try {
    return JSON.parse(text)
  } catch {
    throw invalid('Request body is not valid JSON')
  }
}

/** Same default as the app's bill editor: "Cuenta 19 dic". */
export function defaultTitle(now = new Date()): string {
  return `Cuenta ${now.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' })}`
}

const units = (cents: number) => Math.round(cents) / 100

/** Rounding when dividing line totals by quantity can shift the sum by a few cents. */
function totalTolerance(itemCount: number): number {
  return Math.max(2, itemCount)
}

export async function importBill(req: Request, env: Env): Promise<ImportResponse> {
  requireImportKey(req, env)
  const body = await readImportJson(req)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid('Request body must be a JSON object like {"title": "...", "items": [...], "extra": 0, "total": 0}')
  }
  const { scan, droppedLines } = sanitizeScanDetailed(body)
  if (scan.items.length === 0) {
    throw invalid(
      'No valid items. "items" must be a non-empty list where each entry has a "name" (text) and a price above 0: ' +
        '"unit_price" (price of one unit) or "line_total" (price of the whole line), as numbers like 12.5. ' +
        '"quantity" is optional (default 1). Subtotal/total lines and zero-priced notes are ignored.',
    )
  }
  const input = createBillInput({
    title: scan.title ?? defaultTitle(),
    currency: scan.currency ?? LIMITS.defaultCurrency,
    extraCents: scan.extraCents,
    items: scan.items,
  })
  const store = await getStore(env)
  const state = await store.createBill(input)

  const itemsCents = state.items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0)
  const billCents = itemsCents + state.bill.extraCents
  const printed = scan.totalCents
  return {
    id: state.bill.id,
    url: `${publicOrigin(req, env)}/b/${state.bill.id}`,
    title: state.bill.title,
    currency: state.bill.currency,
    itemCount: state.items.length,
    itemsTotal: units(itemsCents),
    extra: units(state.bill.extraCents),
    billTotal: units(billCents),
    printedTotal: printed === null ? null : units(printed),
    matchesPrintedTotal: printed === null ? null : Math.abs(billCents - printed) <= totalTolerance(state.items.length),
    droppedLines,
  }
}
