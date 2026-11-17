import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Bill, BillState, Claim, ClaimInput, Item, ItemInput, Participant, UpdateBillInput } from '../../../shared/types.ts'
import { sameName, type Store } from './store.ts'
import type { NormalizedCreateBill } from './validate.ts'

interface BillRow {
  id: string
  title: string
  currency: string
  extra_cents: number
  created_at: string
}
interface ItemRow {
  id: string
  bill_id: string
  name: string
  quantity: number
  unit_price_cents: number
  position: number
}
interface ParticipantRow {
  id: string
  bill_id: string
  name: string
}
interface ClaimRow {
  id: string
  item_id: string
  unit: number
  participant_id: string
}

const BILL_COLS = 'id,title,currency,extra_cents,created_at'
const ITEM_COLS = 'id,bill_id,name,quantity,unit_price_cents,position'
const PARTICIPANT_COLS = 'id,bill_id,name'

const toBill = (r: BillRow): Bill => ({
  id: r.id,
  title: r.title,
  currency: r.currency,
  extraCents: Number(r.extra_cents),
  createdAt: r.created_at,
})
const toItem = (r: ItemRow): Item => ({
  id: r.id,
  billId: r.bill_id,
  name: r.name,
  quantity: Number(r.quantity),
  unitPriceCents: Number(r.unit_price_cents),
  position: Number(r.position),
})
const toParticipant = (r: ParticipantRow): Participant => ({ id: r.id, billId: r.bill_id, name: r.name })
const toClaim = (r: ClaimRow): Claim => ({
  id: r.id,
  itemId: r.item_id,
  unit: Number(r.unit),
  participantId: r.participant_id,
})

interface PgError {
  message: string
  code?: string
}

function check<T>(res: { data: T; error: PgError | null }, what: string): T {
  if (res.error) {
    throw new Error(`Supabase ${what} failed: ${res.error.message} (${res.error.code ?? 'no code'})`)
  }
  return res.data
}

export class SupabaseStore implements Store {
  private readonly db: SupabaseClient

  constructor(client: SupabaseClient) {
    this.db = client
  }

  static async connect(url: string, serviceRoleKey: string): Promise<SupabaseStore> {
    const { createClient } = await import('@supabase/supabase-js')
    const client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    return new SupabaseStore(client)
  }

  private async billExists(billId: string): Promise<boolean> {
    const data = check(await this.db.from('bills').select('id').eq('id', billId).maybeSingle(), 'bill lookup')
    return data !== null
  }

  async getState(billId: string): Promise<BillState | null> {
    const [bill, items, participants, claims] = await Promise.all([
      this.db.from('bills').select(BILL_COLS).eq('id', billId).maybeSingle(),
      this.db.from('items').select(ITEM_COLS).eq('bill_id', billId).order('position').order('created_at'),
      this.db.from('participants').select(PARTICIPANT_COLS).eq('bill_id', billId).order('created_at').order('id'),
      this.db
        .from('claims')
        .select('id,item_id,unit,participant_id,items!inner(bill_id)')
        .eq('items.bill_id', billId)
        .order('created_at')
        .order('id'),
    ])
    const billRow = check(bill, 'get bill') as BillRow | null
    if (!billRow) return null
    return {
      bill: toBill(billRow),
      items: (check(items, 'get items') as ItemRow[]).map(toItem),
      participants: (check(participants, 'get participants') as ParticipantRow[]).map(toParticipant),
      claims: (check(claims, 'get claims') as unknown as ClaimRow[]).map(toClaim),
    }
  }

  async createBill(input: NormalizedCreateBill): Promise<BillState> {
    const billRow = check(
      await this.db
        .from('bills')
        .insert({ title: input.title, currency: input.currency, extra_cents: input.extraCents })
        .select(BILL_COLS)
        .single(),
      'create bill',
    ) as BillRow
    if (input.items.length > 0) {
      const rows = input.items.map((it, position) => ({
        bill_id: billRow.id,
        name: it.name,
        quantity: it.quantity,
        unit_price_cents: it.unitPriceCents,
        position,
      }))
      const res = await this.db.from('items').insert(rows)
      if (res.error) {
        // Best effort: do not leave a half-created bill behind.
        await this.db.from('bills').delete().eq('id', billRow.id)
        check(res, 'create items')
      }
    }
    const state = await this.getState(billRow.id)
    if (!state) throw new Error('Bill vanished right after creation')
    return state
  }

  async updateBill(billId: string, patch: UpdateBillInput): Promise<BillState | null> {
    const row: Partial<BillRow> = {}
    if (patch.title !== undefined) row.title = patch.title
    if (patch.currency !== undefined) row.currency = patch.currency
    if (patch.extraCents !== undefined) row.extra_cents = patch.extraCents
    if (Object.keys(row).length > 0) {
      const updated = check(await this.db.from('bills').update(row).eq('id', billId).select('id'), 'update bill')
      if (!updated || updated.length === 0) return null
    }
    return this.getState(billId)
  }

  async replaceItems(billId: string, inputs: ItemInput[]): Promise<BillState | null> {
    if (!(await this.billExists(billId))) return null
    const existing = check(
      await this.db.from('items').select('id,quantity').eq('bill_id', billId),
      'list items',
    ) as Pick<ItemRow, 'id' | 'quantity'>[]
    const existingQty = new Map(existing.map((r) => [r.id, Number(r.quantity)]))

    const rows: ItemRow[] = inputs.map((it, position) => ({
      id: it.id && existingQty.has(it.id) ? it.id : randomUUID(),
      bill_id: billId,
      name: it.name,
      quantity: it.quantity,
      unit_price_cents: it.unitPriceCents,
      position,
    }))
    const keep = new Set(rows.map((r) => r.id))
    const removed = existing.map((r) => r.id).filter((id) => !keep.has(id))

    if (removed.length > 0) {
      check(await this.db.from('items').delete().eq('bill_id', billId).in('id', removed), 'delete items')
    }
    if (rows.length > 0) {
      check(await this.db.from('items').upsert(rows, { onConflict: 'id' }), 'upsert items')
    }
    // Drop claims on units that no longer exist.
    const shrunk = rows.filter((r) => {
      const before = existingQty.get(r.id)
      return before !== undefined && r.quantity < before
    })
    await Promise.all(
      shrunk.map(async (r) =>
        check(await this.db.from('claims').delete().eq('item_id', r.id).gte('unit', r.quantity), 'trim claims'),
      ),
    )
    return this.getState(billId)
  }

  private async listParticipants(billId: string): Promise<Participant[]> {
    const rows = check(
      await this.db.from('participants').select(PARTICIPANT_COLS).eq('bill_id', billId),
      'list participants',
    ) as ParticipantRow[]
    return rows.map(toParticipant)
  }

  async addParticipant(
    billId: string,
    name: string,
  ): Promise<{ participant: Participant; created: boolean } | null> {
    if (!(await this.billExists(billId))) return null
    const found = (await this.listParticipants(billId)).find((p) => sameName(p.name, name))
    if (found) return { participant: found, created: false }

    const res = await this.db
      .from('participants')
      .insert({ bill_id: billId, name })
      .select(PARTICIPANT_COLS)
      .single()
    if (res.error?.code === '23505') {
      // Someone added the same name concurrently: return theirs.
      const raced = (await this.listParticipants(billId)).find((p) => sameName(p.name, name))
      if (raced) return { participant: raced, created: false }
    }
    return { participant: toParticipant(check(res, 'add participant') as ParticipantRow), created: true }
  }

  async removeParticipant(billId: string, participantId: string): Promise<BillState | null> {
    check(
      await this.db.from('participants').delete().eq('bill_id', billId).eq('id', participantId),
      'remove participant',
    )
    return this.getState(billId)
  }

  async addClaim(billId: string, claim: ClaimInput): Promise<BillState | null> {
    check(
      await this.db
        .from('claims')
        .upsert(
          { item_id: claim.itemId, unit: claim.unit, participant_id: claim.participantId },
          { onConflict: 'item_id,unit,participant_id', ignoreDuplicates: true },
        ),
      'add claim',
    )
    return this.getState(billId)
  }

  async removeClaim(billId: string, claim: ClaimInput): Promise<BillState | null> {
    // The handler has already checked that the item belongs to billId.
    check(
      await this.db
        .from('claims')
        .delete()
        .eq('item_id', claim.itemId)
        .eq('unit', claim.unit)
        .eq('participant_id', claim.participantId),
      'remove claim',
    )
    return this.getState(billId)
  }

  async ping(): Promise<void> {
    check(await this.db.from('bills').select('id').limit(1), 'ping')
  }
}
