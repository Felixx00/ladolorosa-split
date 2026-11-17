// Money-splitting core. Pure, no I/O, integer cents only.
import type {
  BillState,
  Item,
  ParticipantSplit,
  SplitLine,
  SplitResult,
  UnclaimedUnit,
} from './types'

/** Defensive: money must be an integer number of cents (NaN/Infinity -> 0). */
function cents(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0
}

/** Number of usable units of an item: a non-negative integer. */
function unitCount(item: Item): number {
  const q = item.quantity
  if (typeof q !== 'number' || !Number.isFinite(q) || q <= 0) return 0
  return Math.floor(q)
}

/**
 * Split `price` among `n` claimants: floor(price / n) each, then the leftover
 * cents go one each to the first claimants. Parts always sum to `price`.
 */
export function splitUnit(price: number, n: number): number[] {
  if (n <= 0) return []
  const base = Math.floor(price / n)
  const leftover = price - base * n // in [0, n)
  const parts: number[] = []
  for (let i = 0; i < n; i++) parts.push(base + (i < leftover ? 1 : 0))
  return parts
}

/**
 * Largest-remainder apportionment of `amount` over `weights` (sum = total > 0).
 * Works on the magnitude of `amount` and re-applies the sign, so a discount is
 * the mirror image of a surcharge. Ties: lower index first.
 * Returned integers sum exactly to `amount`.
 */
export function apportion(amount: number, weights: number[], total: number): number[] {
  if (total <= 0 || amount === 0) return weights.map(() => 0)
  const sign = amount < 0 ? -1n : 1n
  const mag = BigInt(Math.abs(amount))
  const t = BigInt(total)
  const floors: bigint[] = []
  const rems: bigint[] = []
  let assigned = 0n
  for (const w of weights) {
    const num = mag * BigInt(w)
    // floor division for possibly negative numerators
    let q = num / t
    if (num % t !== 0n && num < 0n) q -= 1n
    floors.push(q)
    rems.push(num - q * t)
    assigned += q
  }
  let left = mag - assigned // 0 <= left < weights.length
  const order = weights
    .map((_, i) => i)
    .sort((a, b) => (rems[a] === rems[b] ? a - b : rems[a]! > rems[b]! ? -1 : 1))
  for (let k = 0; left > 0n && k < order.length; k++, left--) {
    const i = order[k]!
    floors[i] = floors[i]! + 1n
  }
  return floors.map((q) => Number(q * sign))
}

export function computeSplit(state: BillState): SplitResult {
  const items = state.items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.position - b.item.position || a.index - b.index)
    .map((x) => x.item)
  const participants = state.participants

  const participantIndex = new Map<string, number>()
  participants.forEach((p, i) => {
    if (!participantIndex.has(p.id)) participantIndex.set(p.id, i)
  })
  const itemById = new Map<string, Item>()
  for (const item of items) if (!itemById.has(item.id)) itemById.set(item.id, item)

  // itemId -> unit -> set of participant indexes
  const claimants = new Map<string, Map<number, Set<number>>>()
  for (const c of state.claims) {
    const item = itemById.get(c.itemId)
    const pIdx = participantIndex.get(c.participantId)
    if (!item || pIdx === undefined) continue
    if (!Number.isInteger(c.unit) || c.unit < 0 || c.unit >= unitCount(item)) continue
    let units = claimants.get(item.id)
    if (!units) claimants.set(item.id, (units = new Map()))
    let set = units.get(c.unit)
    if (!set) units.set(c.unit, (set = new Set()))
    set.add(pIdx)
  }

  const lines: SplitLine[][] = participants.map(() => [])
  const itemsCents: number[] = participants.map(() => 0)
  const unclaimed: UnclaimedUnit[] = []
  let itemsTotalCents = 0

  for (const item of items) {
    const n = unitCount(item)
    const price = cents(item.unitPriceCents)
    itemsTotalCents += n * price
    const units = itemById.get(item.id) === item ? claimants.get(item.id) : undefined
    for (let unit = 0; unit < n; unit++) {
      const set = units?.get(unit)
      if (!set || set.size === 0) {
        unclaimed.push({ itemId: item.id, itemName: item.name, unit, cents: price })
        continue
      }
      const who = [...set].sort((a, b) => a - b)
      const parts = splitUnit(price, who.length)
      who.forEach((p, k) => {
        const part = parts[k]!
        lines[p]!.push({ itemId: item.id, itemName: item.name, unit, sharedBy: who.length, cents: part })
        itemsCents[p]! += part
      })
    }
  }

  const extraTotal = cents(state.bill.extraCents)
  const claimedTotal = itemsCents.reduce((a, b) => a + b, 0)
  const extras = apportion(
    extraTotal,
    [...itemsCents, itemsTotalCents - claimedTotal],
    itemsTotalCents,
  )

  const result: ParticipantSplit[] = participants.map((p, i) => {
    const extra = extras[i] ?? 0
    return {
      participantId: p.id,
      name: p.name,
      lines: lines[i]!,
      itemsCents: itemsCents[i]!,
      extraCents: extra,
      totalCents: itemsCents[i]! + extra,
    }
  })

  const billTotalCents = itemsTotalCents + extraTotal
  const assignedCents = result.reduce((a, p) => a + p.totalCents, 0)
  return {
    participants: result,
    unclaimed,
    itemsTotalCents,
    billTotalCents,
    assignedCents,
    remainingCents: billTotalCents - assignedCents,
  }
}
