import type { BillState, ClaimInput, ItemInput, Participant, UpdateBillInput } from '../../../shared/types.ts'
import type { NormalizedCreateBill } from './validate.ts'

/**
 * Persistence for bills. Inputs are already validated by the handler
 * (shapes, limits, and that referenced ids belong to the bill). Methods that
 * take a billId return null when the bill does not exist.
 *
 * Ordering contract for BillState: items by position, participants and
 * claims in creation order.
 */
export interface Store {
  createBill(input: NormalizedCreateBill): Promise<BillState>
  getState(billId: string): Promise<BillState | null>
  updateBill(billId: string, patch: UpdateBillInput): Promise<BillState | null>
  /**
   * Replace the item list. Inputs with an id update that item (claims on
   * units >= the new quantity are dropped), inputs without id are created,
   * existing items not in the list are deleted with their claims.
   * position = index in the array.
   */
  replaceItems(billId: string, items: ItemInput[]): Promise<BillState | null>
  /** Returns the existing participant if one with the same name (case-insensitive) exists. */
  addParticipant(billId: string, name: string): Promise<{ participant: Participant; created: boolean } | null>
  /** Deletes the participant and their claims. No-op if the participant does not exist. */
  removeParticipant(billId: string, participantId: string): Promise<BillState | null>
  /** Idempotent. */
  addClaim(billId: string, claim: ClaimInput): Promise<BillState | null>
  /** Idempotent. */
  removeClaim(billId: string, claim: ClaimInput): Promise<BillState | null>
  /** Cheap round trip to the database (keep-alive / health). */
  ping(): Promise<void>
}

export function sameName(a: string, b: string): boolean {
  // Matches Postgres lower() closely enough for names (see the unique index in schema.sql).
  return a.toLowerCase() === b.toLowerCase()
}
