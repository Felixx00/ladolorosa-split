// Shared contract between the frontend (src/), the API (netlify/functions/)
// and the split calculation (shared/split.ts). All money is integer cents.

export interface Bill {
  id: string
  title: string
  /** ISO 4217 code, e.g. "EUR" */
  currency: string
  /**
   * Tax / tip / service charge (positive) or discount (negative) that is not
   * part of any item. Spread over participants proportionally to what they owe.
   */
  extraCents: number
  createdAt: string
}

export interface Item {
  id: string
  billId: string
  name: string
  /** Number of units on the bill line (integer >= 1). */
  quantity: number
  /** Price of ONE unit */
  unitPriceCents: number
  /** Order on the bill, ascending */
  position: number
}

export interface Participant {
  id: string
  billId: string
  name: string
}

/**
 * "participantId consumed `numerator / denominator` UNITS of item `itemId`".
 * Each person states their own portion, independently of everyone else:
 * 1/1 = one whole unit, 2/1 = two units, 1/4 = a quarter of one unit
 * (a plate shared by four), 4/3 = one whole unit plus a third of another.
 * At most one claim per (item, participant). Stored in lowest terms.
 * Nothing forces the portions on a line to add up to item.quantity:
 * a line can be under-claimed (someone is missing) or over-claimed (someone
 * miscounted); the split calculation reports both.
 */
export interface Claim {
  id: string
  itemId: string
  participantId: string
  /** Integer >= 1 */
  numerator: number
  /** Integer 1..MAX_DENOMINATOR */
  denominator: number
}

/** Largest "shared between N" the app accepts. */
export const MAX_DENOMINATOR = 30

/** Everything about one bill. Returned by most API endpoints. */
export interface BillState {
  bill: Bill
  items: Item[]
  participants: Participant[]
  claims: Claim[]
}

// ---------- API payloads ----------

export interface ItemInput {
  /** Present when updating an existing item, absent for a new one */
  id?: string
  name: string
  quantity: number
  unitPriceCents: number
}

export interface CreateBillInput {
  title: string
  currency?: string
  extraCents?: number
  items: ItemInput[]
}

export interface UpdateBillInput {
  title?: string
  currency?: string
  extraCents?: number
}

/** One line of a participant's selection: numerator/denominator units of itemId. */
export interface PortionInput {
  itemId: string
  numerator: number
  denominator: number
}

/**
 * Body of PUT /api/bills/:id/participants/:participantId/claims.
 * Replaces ALL claims of that participant in one call (empty list = clear).
 */
export interface SaveClaimsInput {
  claims: PortionInput[]
}

export interface ScanInput {
  /** Base64 without the "data:...;base64," prefix */
  imageBase64: string
  mimeType: string
}

export interface ScanResult {
  title: string | null
  currency: string | null
  items: ItemInput[]
  /** Tax/tip/service not included in item prices, minus discounts. 0 if none. */
  extraCents: number
  /** Grand total printed on the bill, if readable. Used as a sanity check. */
  totalCents: number | null
}

export interface ApiError {
  error: string
  /** Machine-readable, e.g. "not_configured", "unauthorized", "not_found", "invalid" */
  code: string
}

// ---------- Split calculation (shared/split.ts) ----------

export interface SplitLine {
  itemId: string
  itemName: string
  /** The participant's portion of this item, in units, lowest terms */
  numerator: number
  denominator: number
  /** What that portion costs this participant */
  cents: number
}

/** Per bill line: how much of it has been claimed. */
export interface ItemStatus {
  itemId: string
  itemName: string
  quantity: number
  /** Sum of all portions on this line, in units, lowest terms (0/1 if none) */
  claimedNumerator: number
  claimedDenominator: number
  /** "exact": portions add up to quantity. "under": some left. "over": more claimed than exists. */
  state: 'exact' | 'under' | 'over'
  /** Sum of what participants pay for this line */
  assignedCents: number
  /** quantity * unitPriceCents - assignedCents. Positive when under, negative when over, 0 when exact. */
  remainingCents: number
  /** Who is on this line, in participant order */
  participantIds: string[]
}

export interface ParticipantSplit {
  participantId: string
  name: string
  lines: SplitLine[]
  /** Sum of lines */
  itemsCents: number
  /** This participant's part of bill.extraCents */
  extraCents: number
  /** itemsCents + extraCents */
  totalCents: number
}

export interface SplitResult {
  participants: ParticipantSplit[]
  /** One entry per bill line, in bill order */
  items: ItemStatus[]
  /** Sum of quantity * unitPriceCents over all items */
  itemsTotalCents: number
  /** itemsTotalCents + bill.extraCents */
  billTotalCents: number
  /** Sum of every participant's totalCents */
  assignedCents: number
  /** billTotalCents - assignedCents: what nobody is paying for yet */
  remainingCents: number
}
