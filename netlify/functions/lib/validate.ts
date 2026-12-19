import { MAX_DENOMINATOR } from '../../../shared/types.ts'
import type { CreateBillInput, ItemInput, PortionInput, UpdateBillInput } from '../../../shared/types.ts'
import { invalid } from './errors.ts'

export const LIMITS = {
  titleMax: 80,
  itemNameMax: 80,
  quantityMin: 1,
  quantityMax: 99,
  unitPriceMax: 10_000_000,
  extraAbsMax: 10_000_000,
  maxItems: 200,
  maxParticipants: 50,
  participantNameMax: 40,
  defaultCurrency: 'EUR',
} as const

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/** Length in user-visible characters (code points), not UTF-16 units. */
function charLength(s: string): number {
  return [...s].length
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function requireObject(value: unknown, what = 'El cuerpo de la petición'): Record<string, unknown> {
  if (!isObject(value)) throw invalid(`${what}: debe ser un objeto JSON`)
  return value
}

export function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw invalid(`${field}: debe ser un texto`)
  const trimmed = value.trim().replace(/\s+/g, ' ')
  const len = charLength(trimmed)
  if (len < 1) throw invalid(`${field}: no puede estar vacío`)
  if (len > max) throw invalid(`${field}: máximo ${max} caracteres`)
  return trimmed
}

export function int(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw invalid(`${field}: debe ser un número entero`)
  }
  if (value < min || value > max) throw invalid(`${field}: debe estar entre ${min} y ${max}`)
  return value
}

export function currency(value: unknown): string {
  if (typeof value !== 'string') throw invalid('currency: debe ser un texto')
  const c = value.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(c)) throw invalid('currency: debe ser un código ISO 4217 de 3 letras')
  return c
}

export function extraCents(value: unknown): number {
  return int(value, 'extraCents', -LIMITS.extraAbsMax, LIMITS.extraAbsMax)
}

export function itemInput(value: unknown, index: number, allowId: boolean): ItemInput {
  const o = requireObject(value, `items[${index}]`)
  const item: ItemInput = {
    name: text(o.name, `items[${index}].name`, LIMITS.itemNameMax),
    quantity: int(o.quantity, `items[${index}].quantity`, LIMITS.quantityMin, LIMITS.quantityMax),
    unitPriceCents: int(o.unitPriceCents, `items[${index}].unitPriceCents`, 0, LIMITS.unitPriceMax),
  }
  if (allowId && o.id !== undefined && o.id !== null) {
    if (!isUuid(o.id)) throw invalid(`items[${index}].id: debe ser un UUID`)
    item.id = o.id.toLowerCase()
  }
  return item
}

export function itemList(value: unknown, allowIds: boolean): ItemInput[] {
  if (!Array.isArray(value)) throw invalid('items: debe ser una lista')
  if (value.length > LIMITS.maxItems) throw invalid(`Una cuenta puede tener como máximo ${LIMITS.maxItems} artículos`)
  const items = value.map((v, i) => itemInput(v, i, allowIds))
  if (allowIds) {
    const seen = new Set<string>()
    for (const it of items) {
      if (!it.id) continue
      if (seen.has(it.id)) throw invalid(`El artículo ${it.id} aparece dos veces`)
      seen.add(it.id)
    }
  }
  return items
}

export interface NormalizedCreateBill {
  title: string
  currency: string
  extraCents: number
  items: ItemInput[]
}

export function createBillInput(body: unknown): NormalizedCreateBill {
  const o = requireObject(body) as Partial<Record<keyof CreateBillInput, unknown>>
  return {
    title: text(o.title, 'title', LIMITS.titleMax),
    currency: o.currency === undefined || o.currency === null ? LIMITS.defaultCurrency : currency(o.currency),
    extraCents: o.extraCents === undefined || o.extraCents === null ? 0 : extraCents(o.extraCents),
    items: itemList(o.items ?? [], false),
  }
}

export function updateBillInput(body: unknown): UpdateBillInput {
  const o = requireObject(body) as Partial<Record<keyof UpdateBillInput, unknown>>
  const patch: UpdateBillInput = {}
  if (o.title !== undefined) patch.title = text(o.title, 'title', LIMITS.titleMax)
  if (o.currency !== undefined) patch.currency = currency(o.currency)
  if (o.extraCents !== undefined) patch.extraCents = extraCents(o.extraCents)
  return patch
}

export function participantName(body: unknown): string {
  const o = requireObject(body)
  return text(o.name, 'name', LIMITS.participantNameMax)
}

function gcd(a: number, b: number): number {
  while (b !== 0) [a, b] = [b, a % b]
  return a
}

/**
 * Shape-only validation of a participant's selection (SaveClaimsInput):
 * itemId is a UUID and appears once, numerator >= 1, denominator
 * 1..MAX_DENOMINATOR. Portions come back in lowest terms. The handler checks
 * the items against the bill and each portion against the item's quantity.
 */
export function saveClaimsInput(body: unknown): PortionInput[] {
  const o = requireObject(body)
  if (!Array.isArray(o.claims)) throw invalid('claims: debe ser una lista')
  if (o.claims.length > LIMITS.maxItems) throw invalid(`claims: máximo ${LIMITS.maxItems} elementos`)
  const seen = new Set<string>()
  return o.claims.map((value: unknown, i: number): PortionInput => {
    const c = requireObject(value, `claims[${i}]`)
    if (!isUuid(c.itemId)) throw invalid(`claims[${i}].itemId: debe ser un UUID`)
    const itemId = c.itemId.toLowerCase()
    if (seen.has(itemId)) throw invalid(`claims[${i}]: el artículo aparece dos veces`)
    seen.add(itemId)
    const numerator = int(c.numerator, `claims[${i}].numerator`, 1, LIMITS.quantityMax * MAX_DENOMINATOR)
    const denominator = int(c.denominator, `claims[${i}].denominator`, 1, MAX_DENOMINATOR)
    const g = gcd(numerator, denominator)
    return { itemId, numerator: numerator / g, denominator: denominator / g }
  })
}
