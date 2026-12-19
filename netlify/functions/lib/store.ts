import type { BillState, Claim, Item, ItemInput, Participant, PortionInput, UpdateBillInput } from '../../../shared/types.ts'
import type { NormalizedCreateBill } from './validate.ts'

/**
 * Persistence for bills. Inputs are already validated by the handler
 * (shapes, limits, and that referenced ids belong to the bill). Methods that
 * take a billId return null when the bill does not exist.
 *
 * Ordering contract for BillState: items by position, participants in
 * creation order, claims by item position then participant creation order
 * (see sortClaims).
 */
export interface Store {
  createBill(input: NormalizedCreateBill): Promise<BillState>
  getState(billId: string): Promise<BillState | null>
  updateBill(billId: string, patch: UpdateBillInput): Promise<BillState | null>
  /**
   * Replace the item list. Inputs with an id update that item (claims whose
   * portion is larger than the new quantity are dropped, i.e.
   * numerator > quantity * denominator), inputs without id are created,
   * existing items not in the list are deleted with their claims.
   * position = index in the array.
   */
  replaceItems(billId: string, items: ItemInput[]): Promise<BillState | null>
  /** Returns the existing participant if one with the same name (case-insensitive) exists. */
  addParticipant(billId: string, name: string): Promise<{ participant: Participant; created: boolean } | null>
  /** Deletes the participant and their claims. No-op if the participant does not exist. */
  removeParticipant(billId: string, participantId: string): Promise<BillState | null>
  /**
   * Replace ALL claims of the participant with `portions` (empty = clear).
   * The handler has checked that the participant and every item belong to
   * the bill, that no item repeats, and that portions are in lowest terms
   * and fit the item's quantity.
   */
  setParticipantClaims(billId: string, participantId: string, portions: PortionInput[]): Promise<BillState | null>
  /** Cheap round trip to the database (keep-alive / health). */
  ping(): Promise<void>
}

/** True when the portion numerator/denominator fits in `quantity` units. */
export function portionFits(c: Pick<Claim, 'numerator' | 'denominator'>, quantity: number): boolean {
  return c.numerator <= quantity * c.denominator
}

/** Claims ordered by item (in the given item order), then participant (in the given order). */
export function sortClaims(items: Item[], participants: Participant[], claims: Claim[]): Claim[] {
  const itemIdx = new Map(items.map((it, i) => [it.id, i]))
  const personIdx = new Map(participants.map((p, i) => [p.id, i]))
  const at = (m: Map<string, number>, id: string) => m.get(id) ?? Number.MAX_SAFE_INTEGER
  return [...claims].sort(
    (a, b) =>
      at(itemIdx, a.itemId) - at(itemIdx, b.itemId) || at(personIdx, a.participantId) - at(personIdx, b.participantId),
  )
}

export function sameName(a: string, b: string): boolean {
  // Matches Postgres lower() closely enough for names (see the unique index in schema.sql).
  return a.toLowerCase() === b.toLowerCase()
}
