// Read-only helpers over a BillState for the bill screens, plus "my portions" drafts.

import type { BillState, Claim, Item, PortionInput } from '../../shared/types'
import { MAX_DENOMINATOR } from '../../shared/types'
import type { Frac } from '../fraction'
import { cmp, eq, frac, isZero, whole } from '../fraction'

/** itemId -> my portion of that line, in units. Lines I did not have are absent. */
export type Portions = Record<string, Frac>

/** What `participantId` has saved on the server */
export function savedPortions(state: BillState, participantId: string): Portions {
  const out: Portions = {}
  for (const c of state.claims) {
    if (c.participantId === participantId) out[c.itemId] = frac(c.numerator, c.denominator)
  }
  return out
}

export function samePortions(a: Portions, b: Portions): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const k of keys) {
    const x = a[k]
    const y = b[k]
    if (!x || !y || !eq(x, y)) return false
  }
  return true
}

/** Set (or clear, with 0) one line of a portions map, without mutating it */
export function withPortion(p: Portions, itemId: string, value: Frac): Portions {
  const next = { ...p }
  if (isZero(value)) delete next[itemId]
  else next[itemId] = value
  return next
}

export function toPortionInputs(p: Portions): PortionInput[] {
  return Object.entries(p)
    .filter(([, f]) => f.n > 0)
    .map(([itemId, f]) => ({ itemId, numerator: f.n, denominator: f.d }))
}

/** The bill as it would be if `participantId`'s saved claims were replaced by `portions` */
export function withDraft(state: BillState, participantId: string, portions: Portions): BillState {
  const others = state.claims.filter((c) => c.participantId !== participantId)
  const mine: Claim[] = Object.entries(portions).map(([itemId, f]) => ({
    id: `draft:${itemId}`,
    itemId,
    participantId,
    numerator: f.n,
    denominator: f.d,
  }))
  return { ...state, claims: [...others, ...mine] }
}

/**
 * Make a draft valid against the current items: drop lines that no longer
 * exist and clamp portions larger than the line's quantity.
 * `removed` counts dropped lines; `clamped` names the lines that were lowered.
 */
export function fitPortions(items: Item[], p: Portions): { portions: Portions; removed: number; clamped: string[] } {
  const byId = new Map(items.map((i) => [i.id, i]))
  const portions: Portions = {}
  const clamped: string[] = []
  let removed = 0
  for (const [itemId, f] of Object.entries(p)) {
    const item = byId.get(itemId)
    if (!item || f.n <= 0 || f.d > MAX_DENOMINATOR) {
      removed++
      continue
    }
    const max = whole(item.quantity)
    if (cmp(f, max) > 0) {
      portions[itemId] = max
      clamped.push(item.name)
    } else {
      portions[itemId] = f
    }
  }
  return { portions, removed, clamped }
}

/** Others' saved portions on one line, in participant order */
export function othersOn(state: BillState, itemId: string, me: string): { id: string; name: string; portion: Frac }[] {
  const order = new Map(state.participants.map((p, i) => [p.id, i]))
  const names = new Map(state.participants.map((p) => [p.id, p.name]))
  return state.claims
    .filter((c) => c.itemId === itemId && c.participantId !== me && names.has(c.participantId))
    .sort((a, b) => (order.get(a.participantId) ?? 0) - (order.get(b.participantId) ?? 0))
    .map((c) => ({ id: c.participantId, name: names.get(c.participantId) ?? 'Alguien', portion: frac(c.numerator, c.denominator) }))
}

/**
 * The "shared between N" others on this line used most (e.g. two people saved
 * 1/4 -> 4), so it can be offered first. Null when nobody shared it.
 */
export function suggestedDenominator(others: { portion: Frac }[]): number | null {
  const counts = new Map<number, number>()
  for (const o of others) {
    const d = o.portion.d
    if (d > 1) counts.set(d, (counts.get(d) ?? 0) + 1)
  }
  let best: number | null = null
  let bestCount = 0
  for (const [d, n] of counts) {
    if (n > bestCount || (n === bestCount && best !== null && d < best)) {
      best = d
      bestCount = n
    }
  }
  return best
}

/** Display name used for "me" in name lists */
const ME_LABEL = 'Tú'

/** Ids -> display names, "Tú" first */
export function namesFor(ids: string[], me: string | null, nameOf: (id: string) => string): string[] {
  const sorted = [...ids].sort((a, b) => (a === me ? -1 : b === me ? 1 : 0))
  return sorted.map((id) => (id === me ? ME_LABEL : nameOf(id)))
}

/** ["Tú", "Ana", "Luis"] -> "Tú, Ana y Luis" */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  const last = names[names.length - 1]
  // "y" becomes "e" before an /i/ sound: "Ana e Inés", "Luis e Hilario" (but "y Hierro")
  const and = /^h?[iíIÍ](?![aeiouáéíóú])/i.test(last) ? 'e' : 'y'
  return `${names.slice(0, -1).join(', ')} ${and} ${last}`
}
