// Read-only helpers over a BillState + SplitResult for the bill screens.

import type { BillState, Item, SplitResult } from '../../shared/types'

/** unit index -> participant ids that claimed it (in claim order). Only units with claimants. */
export function claimantsByUnit(state: BillState, itemId: string): Map<number, string[]> {
  const map = new Map<number, string[]>()
  for (const c of state.claims) {
    if (c.itemId !== itemId) continue
    const list = map.get(c.unit)
    if (list) {
      if (!list.includes(c.participantId)) list.push(c.participantId)
    } else {
      map.set(c.unit, [c.participantId])
    }
  }
  return map
}

/** Lowest unit index nobody has claimed, or null when the line is fully taken */
export function lowestFreeUnit(item: Item, byUnit: Map<number, string[]>): number | null {
  for (let u = 0; u < item.quantity; u++) {
    if (!byUnit.get(u)?.length) return u
  }
  return null
}

export function freeUnitCount(item: Item, byUnit: Map<number, string[]>): number {
  let n = 0
  for (let u = 0; u < item.quantity; u++) if (!byUnit.get(u)?.length) n++
  return n
}

/** "itemId:unit" -> (participantId -> cents) from the split result */
export function unitShares(split: SplitResult): Map<string, Map<string, number>> {
  const map = new Map<string, Map<string, number>>()
  for (const p of split.participants) {
    for (const line of p.lines) {
      const key = `${line.itemId}:${line.unit}`
      let m = map.get(key)
      if (!m) {
        m = new Map()
        map.set(key, m)
      }
      m.set(p.participantId, line.cents)
    }
  }
  return map
}

/** What one person pays for one share of a unit (the largest share when cents don't divide evenly) */
export function eachCents(item: Item, unit: number, claimantCount: number, shares: Map<string, Map<string, number>>): number {
  const m = shares.get(`${item.id}:${unit}`)
  if (m && m.size > 0) return Math.max(...m.values())
  // Fallback (split not computed for this unit): integer estimate
  return claimantCount > 0 ? Math.ceil(item.unitPriceCents / claimantCount) : item.unitPriceCents
}

/** Display name used for "me" in name lists */
export const ME_LABEL = 'Tú'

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
