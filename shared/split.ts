// Money-splitting core. Pure, no I/O, integer cents out, exact rational
// arithmetic inside (BigInt numerators / denominators, never floating money).
//
// Claiming model: every participant states, independently, the portion of a
// bill line they consumed, as a fraction of UNITS (1/1 = one unit, 1/4 = a
// quarter of one unit, 4/3 = one unit and a third). Portions on a line are not
// forced to add up: a line can be under- or over-claimed and the result says so.
import type {
  BillState,
  Item,
  ItemStatus,
  ParticipantSplit,
  SplitLine,
  SplitResult,
} from './types.ts'
import { MAX_DENOMINATOR } from './types.ts'

/** Defensive: money must be an integer number of cents (NaN/Infinity -> 0). */
function cents(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0
}

/** Item position usable for sorting (malformed -> 0). */
function sortKey(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** Number of usable units of an item: a non-negative integer. */
function unitCount(item: Item): number {
  const q = item.quantity
  if (typeof q !== 'number' || !Number.isFinite(q) || q <= 0) return 0
  return Math.floor(q)
}

function abs(x: bigint): bigint {
  return x < 0n ? -x : x
}

function gcd(a: bigint, b: bigint): bigint {
  a = abs(a)
  b = abs(b)
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}

/** Non-negative rational in lowest terms; den > 0. */
interface Frac {
  num: bigint
  den: bigint
}

function frac(num: bigint, den: bigint): Frac {
  if (num === 0n) return { num: 0n, den: 1n }
  const g = gcd(num, den)
  return { num: num / g, den: den / g }
}

function addFrac(a: Frac, b: Frac): Frac {
  return frac(a.num * b.den + b.num * a.den, a.den * b.den)
}

/** Is `value` usable as a claim numerator / denominator? */
function isPositiveInt(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max
}

/**
 * Largest-remainder apportionment of `amount` over integer `weights` whose sum
 * is `total` (> 0). Works on the magnitude of `amount` and re-applies the
 * sign, so a discount is the mirror image of a surcharge. Ties: lower index
 * first. Returned integers sum exactly to `amount`.
 */
function apportionBig(amount: bigint, weights: bigint[], total: bigint): bigint[] {
  if (total <= 0n || amount === 0n) return weights.map(() => 0n)
  const sign = amount < 0n ? -1n : 1n
  const mag = abs(amount)
  const floors: bigint[] = []
  const rems: bigint[] = []
  let assigned = 0n
  for (const w of weights) {
    const num = mag * w
    // floor division for possibly negative numerators
    let q = num / total
    if (num % total !== 0n && num < 0n) q -= 1n
    floors.push(q)
    rems.push(num - q * total)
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
  return floors.map((q) => q * sign)
}

/**
 * Number-typed wrapper of the largest-remainder apportionment (see
 * apportionBig). Weights and total must be integers; returns integers that
 * sum exactly to `amount` (or all zeros when `total` <= 0).
 */
export function apportion(amount: number, weights: number[], total: number): number[] {
  return apportionBig(
    BigInt(cents(amount)),
    weights.map((w) => BigInt(cents(w))),
    BigInt(cents(total)),
  ).map(Number)
}

interface ValidClaim {
  pIdx: number
  portion: Frac
}

/**
 * Cents of one line for each claimant. Quotas are |p| * f_k (exact rationals);
 * the line total T is |p| * claimed rounded half up (exactly |p| * q when the
 * line is exact). Everyone gets floor(quota), then the cents still needed to
 * reach T go one each to the largest fractional remainders (ties: participant
 * order). So each claimant is within 1 cent of |p| * f_k and the parts sum to
 * T. Negative prices are mirrored.
 */
function splitLine(
  price: number,
  claimed: Frac,
  claims: ValidClaim[],
): { total: bigint; parts: bigint[] } {
  if (claims.length === 0 || price === 0) return { total: 0n, parts: claims.map(() => 0n) }
  const sign = price < 0 ? -1n : 1n
  const p = BigInt(Math.abs(price))
  // round half up of p * claimed
  const total = (2n * p * claimed.num + claimed.den) / (2n * claimed.den)

  const floors: bigint[] = []
  const remNum: bigint[] = [] // remainder_k = remNum[k] / den[k]
  let assigned = 0n
  for (const c of claims) {
    const num = p * c.portion.num
    const q = num / c.portion.den
    floors.push(q)
    remNum.push(num - q * c.portion.den)
    assigned += q
  }
  let left = total - assigned // 0 <= left <= number of non-zero remainders
  const order = claims
    .map((_, i) => i)
    .sort((a, b) => {
      const ra = remNum[a]! * claims[b]!.portion.den
      const rb = remNum[b]! * claims[a]!.portion.den
      return ra === rb ? a - b : ra > rb ? -1 : 1
    })
  for (let k = 0; left > 0n && k < order.length; k++, left--) {
    const i = order[k]!
    floors[i] = floors[i]! + 1n
  }
  return { total: total * sign, parts: floors.map((x) => x * sign) }
}

export function computeSplit(state: BillState): SplitResult {
  const items = (state.items ?? [])
    .map((item, index) => ({ item, index }))
    .sort((a, b) => sortKey(a.item.position) - sortKey(b.item.position) || a.index - b.index)
    .map((x) => x.item)
  const participants = state.participants ?? []

  const participantIndex = new Map<string, number>()
  participants.forEach((p, i) => {
    if (!participantIndex.has(p.id)) participantIndex.set(p.id, i)
  })
  const itemById = new Map<string, Item>()
  for (const item of items) if (!itemById.has(item.id)) itemById.set(item.id, item)

  // itemId -> participant index -> portion (first valid claim wins)
  const claimsByItem = new Map<string, Map<number, Frac>>()
  for (const c of state.claims ?? []) {
    if (!c || typeof c !== 'object') continue
    const item = itemById.get(c.itemId)
    const pIdx = participantIndex.get(c.participantId)
    if (!item || pIdx === undefined) continue
    if (!isPositiveInt(c.numerator, Number.MAX_SAFE_INTEGER)) continue
    if (!isPositiveInt(c.denominator, MAX_DENOMINATOR)) continue
    let byParticipant = claimsByItem.get(item.id)
    if (!byParticipant) claimsByItem.set(item.id, (byParticipant = new Map()))
    if (byParticipant.has(pIdx)) continue
    byParticipant.set(pIdx, frac(BigInt(c.numerator), BigInt(c.denominator)))
  }

  const lines: SplitLine[][] = participants.map(() => [])
  const itemsCents: number[] = participants.map(() => 0)
  const statuses: ItemStatus[] = []
  let itemsTotalCents = 0

  for (const item of items) {
    const q = unitCount(item)
    const price = cents(item.unitPriceCents)
    const lineValue = q * price
    itemsTotalCents += lineValue

    // Claims belong to the first item with this id; duplicates get none.
    const byParticipant = itemById.get(item.id) === item ? claimsByItem.get(item.id) : undefined
    const claims: ValidClaim[] = byParticipant
      ? [...byParticipant.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([pIdx, portion]) => ({ pIdx, portion }))
      : []

    let claimed: Frac = { num: 0n, den: 1n }
    for (const c of claims) claimed = addFrac(claimed, c.portion)
    const qBig = BigInt(q) * claimed.den
    const lineState: ItemStatus['state'] =
      claimed.num === qBig ? 'exact' : claimed.num < qBig ? 'under' : 'over'

    const { total, parts } = splitLine(price, claimed, claims)
    const assigned = Number(total)
    claims.forEach((c, k) => {
      const part = Number(parts[k]!)
      lines[c.pIdx]!.push({
        itemId: item.id,
        itemName: item.name,
        numerator: Number(c.portion.num),
        denominator: Number(c.portion.den),
        cents: part,
      })
      itemsCents[c.pIdx]! += part
    })

    statuses.push({
      itemId: item.id,
      itemName: item.name,
      quantity: q,
      claimedNumerator: Number(claimed.num),
      claimedDenominator: Number(claimed.den),
      state: lineState,
      assignedCents: assigned,
      remainingCents: lineValue - assigned,
      participantIds: claims.map((c) => participants[c.pIdx]!.id),
    })
  }

  // Extras: proportional to item value, with one bucket for what nobody claimed.
  const extraTotal = cents(state.bill?.extraCents)
  const claimedTotal = itemsCents.reduce((a, b) => a + b, 0)
  const weights = [...itemsCents, Math.max(0, itemsTotalCents - claimedTotal)].map((w) => BigInt(w))
  const weightTotal = weights.reduce((a, b) => a + b, 0n)
  const extras = apportionBig(BigInt(extraTotal), weights, weightTotal).map(Number)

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
    items: statuses,
    itemsTotalCents,
    billTotalCents,
    assignedCents,
    remainingCents: billTotalCents - assignedCents,
  }
}
