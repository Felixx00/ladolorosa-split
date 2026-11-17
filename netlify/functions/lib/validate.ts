import type { ClaimInput, CreateBillInput, ItemInput, UpdateBillInput } from '../../../shared/types.ts'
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

export function requireObject(value: unknown, what = 'Request body'): Record<string, unknown> {
  if (!isObject(value)) throw invalid(`${what} must be a JSON object`)
  return value
}

export function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw invalid(`${field} must be a string`)
  const trimmed = value.trim().replace(/\s+/g, ' ')
  const len = charLength(trimmed)
  if (len < 1) throw invalid(`${field} must not be empty`)
  if (len > max) throw invalid(`${field} must be at most ${max} characters`)
  return trimmed
}

export function int(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw invalid(`${field} must be an integer`)
  }
  if (value < min || value > max) throw invalid(`${field} must be between ${min} and ${max}`)
  return value
}

export function currency(value: unknown): string {
  if (typeof value !== 'string') throw invalid('currency must be a string')
  const c = value.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(c)) throw invalid('currency must be a 3-letter ISO 4217 code')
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
    if (!isUuid(o.id)) throw invalid(`items[${index}].id must be a UUID`)
    item.id = o.id.toLowerCase()
  }
  return item
}

export function itemList(value: unknown, allowIds: boolean): ItemInput[] {
  if (!Array.isArray(value)) throw invalid('items must be an array')
  if (value.length > LIMITS.maxItems) throw invalid(`A bill can have at most ${LIMITS.maxItems} items`)
  const items = value.map((v, i) => itemInput(v, i, allowIds))
  if (allowIds) {
    const seen = new Set<string>()
    for (const it of items) {
      if (!it.id) continue
      if (seen.has(it.id)) throw invalid(`Item id ${it.id} appears twice`)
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

/** Shape-only validation; the handler checks ids and unit against the bill. */
export function claimInput(body: unknown): ClaimInput {
  const o = requireObject(body)
  if (!isUuid(o.itemId)) throw invalid('itemId must be a UUID')
  if (!isUuid(o.participantId)) throw invalid('participantId must be a UUID')
  return {
    itemId: o.itemId.toLowerCase(),
    participantId: o.participantId.toLowerCase(),
    unit: int(o.unit, 'unit', 0, LIMITS.quantityMax - 1),
  }
}
