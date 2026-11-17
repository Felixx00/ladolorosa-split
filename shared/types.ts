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
  /** Number of units on the bill line (integer >= 1). Each unit is a slot. */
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
 * "participantId had (a share of) unit number `unit` of item `itemId`".
 * A unit is split equally among every participant that has a claim on it.
 */
export interface Claim {
  id: string
  itemId: string
  /** 0-based unit index, 0 <= unit < item.quantity */
  unit: number
  participantId: string
}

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

export interface ClaimInput {
  itemId: string
  unit: number
  participantId: string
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
  unit: number
  /** How many participants share this unit (>= 1) */
  sharedBy: number
  /** This participant's part of the unit price */
  cents: number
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

export interface UnclaimedUnit {
  itemId: string
  itemName: string
  unit: number
  cents: number
}

export interface SplitResult {
  participants: ParticipantSplit[]
  unclaimed: UnclaimedUnit[]
  /** Sum of quantity * unitPriceCents over all items */
  itemsTotalCents: number
  /** itemsTotalCents + bill.extraCents */
  billTotalCents: number
  /** Sum of every participant's totalCents */
  assignedCents: number
  /** billTotalCents - assignedCents: what nobody is paying for yet */
  remainingCents: number
}
