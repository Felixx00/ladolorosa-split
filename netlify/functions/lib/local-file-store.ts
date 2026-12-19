import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Bill, BillState, Claim, Item, ItemInput, Participant, PortionInput, UpdateBillInput } from '../../../shared/types.ts'
import { portionFits, sameName, sortClaims, type Store } from './store.ts'
import type { NormalizedCreateBill } from './validate.ts'

interface Db {
  bills: Bill[]
  items: Item[]
  participants: Participant[]
  claims: Claim[]
}

const emptyDb = (): Db => ({ bills: [], items: [], participants: [], claims: [] })

/**
 * Claims written before the portion model had `unit` instead of
 * numerator/denominator. Drop anything that is not a valid portion so an old
 * .data/dev-db.json still loads.
 */
function isPortionClaim(c: unknown): c is Claim {
  if (typeof c !== 'object' || c === null) return false
  const { numerator, denominator } = c as Partial<Claim>
  return Number.isInteger(numerator) && Number.isInteger(denominator) && numerator! >= 1 && denominator! >= 1
}

/**
 * Development-only store: a single JSON file. Every operation reads the file,
 * applies the change and writes it back atomically; operations are serialized
 * within the process. Not meant for production.
 */
export class LocalFileStore implements Store {
  readonly path: string
  private queue: Promise<unknown> = Promise.resolve()

  constructor(path: string) {
    this.path = path
  }

  private async load(): Promise<Db> {
    try {
      const raw = await readFile(this.path, 'utf8')
      const db = { ...emptyDb(), ...(JSON.parse(raw) as Partial<Db>) }
      db.claims = Array.isArray(db.claims) ? db.claims.filter(isPortionClaim) : []
      return db
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return emptyDb()
      throw err
    }
  }

  private async save(db: Db): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.${process.pid}.${randomUUID()}.tmp`
    await writeFile(tmp, JSON.stringify(db, null, 2), 'utf8')
    await rename(tmp, this.path)
  }

  /** Run fn on the db; save only when it returns { save: true }. */
  private run<T>(fn: (db: Db) => { result: T; save: boolean }): Promise<T> {
    const next = this.queue.then(async () => {
      const db = await this.load()
      const { result, save } = fn(db)
      if (save) await this.save(db)
      return result
    })
    this.queue = next.catch(() => undefined)
    return next
  }

  private static state(db: Db, billId: string): BillState | null {
    const bill = db.bills.find((b) => b.id === billId)
    if (!bill) return null
    const items = db.items.filter((i) => i.billId === billId).sort((a, b) => a.position - b.position)
    const itemIds = new Set(items.map((i) => i.id))
    const participants = db.participants.filter((p) => p.billId === billId)
    const claims = db.claims.filter((c) => itemIds.has(c.itemId)).map((c) => ({ ...c }))
    return {
      bill: { ...bill },
      items: items.map((i) => ({ ...i })),
      participants: participants.map((p) => ({ ...p })),
      claims: sortClaims(items, participants, claims),
    }
  }

  createBill(input: NormalizedCreateBill): Promise<BillState> {
    return this.run((db) => {
      const bill: Bill = {
        id: randomUUID(),
        title: input.title,
        currency: input.currency,
        extraCents: input.extraCents,
        createdAt: new Date().toISOString(),
      }
      db.bills.push(bill)
      input.items.forEach((it, position) => {
        db.items.push({
          id: randomUUID(),
          billId: bill.id,
          name: it.name,
          quantity: it.quantity,
          unitPriceCents: it.unitPriceCents,
          position,
        })
      })
      return { result: LocalFileStore.state(db, bill.id)!, save: true }
    })
  }

  getState(billId: string): Promise<BillState | null> {
    return this.run((db) => ({ result: LocalFileStore.state(db, billId), save: false }))
  }

  updateBill(billId: string, patch: UpdateBillInput): Promise<BillState | null> {
    return this.run((db) => {
      const bill = db.bills.find((b) => b.id === billId)
      if (!bill) return { result: null, save: false }
      if (patch.title !== undefined) bill.title = patch.title
      if (patch.currency !== undefined) bill.currency = patch.currency
      if (patch.extraCents !== undefined) bill.extraCents = patch.extraCents
      return { result: LocalFileStore.state(db, billId), save: true }
    })
  }

  replaceItems(billId: string, inputs: ItemInput[]): Promise<BillState | null> {
    return this.run((db) => {
      if (!db.bills.some((b) => b.id === billId)) return { result: null, save: false }
      const existing = new Map(db.items.filter((i) => i.billId === billId).map((i) => [i.id, i]))
      const kept = new Map<string, Item>()
      const created: Item[] = []
      inputs.forEach((input, position) => {
        const current = input.id ? existing.get(input.id) : undefined
        if (current) {
          current.name = input.name
          current.quantity = input.quantity
          current.unitPriceCents = input.unitPriceCents
          current.position = position
          kept.set(current.id, current)
        } else {
          created.push({
            id: randomUUID(),
            billId,
            name: input.name,
            quantity: input.quantity,
            unitPriceCents: input.unitPriceCents,
            position,
          })
        }
      })
      const removed = new Set([...existing.keys()].filter((id) => !kept.has(id)))
      db.items = db.items.filter((i) => !removed.has(i.id)).concat(created)
      db.claims = db.claims.filter((c) => {
        if (removed.has(c.itemId)) return false
        const item = kept.get(c.itemId)
        return !item || portionFits(c, item.quantity)
      })
      return { result: LocalFileStore.state(db, billId), save: true }
    })
  }

  addParticipant(billId: string, name: string): Promise<{ participant: Participant; created: boolean } | null> {
    return this.run<{ participant: Participant; created: boolean } | null>((db) => {
      if (!db.bills.some((b) => b.id === billId)) return { result: null, save: false }
      const existing = db.participants.find((p) => p.billId === billId && sameName(p.name, name))
      if (existing) return { result: { participant: { ...existing }, created: false }, save: false }
      const participant: Participant = { id: randomUUID(), billId, name }
      db.participants.push(participant)
      return { result: { participant: { ...participant }, created: true }, save: true }
    })
  }

  removeParticipant(billId: string, participantId: string): Promise<BillState | null> {
    return this.run((db) => {
      if (!db.bills.some((b) => b.id === billId)) return { result: null, save: false }
      const target = db.participants.find((p) => p.id === participantId && p.billId === billId)
      if (target) {
        db.participants = db.participants.filter((p) => p !== target)
        db.claims = db.claims.filter((c) => c.participantId !== participantId)
      }
      return { result: LocalFileStore.state(db, billId), save: Boolean(target) }
    })
  }

  setParticipantClaims(billId: string, participantId: string, portions: PortionInput[]): Promise<BillState | null> {
    return this.run((db) => {
      if (!db.bills.some((b) => b.id === billId)) return { result: null, save: false }
      db.claims = db.claims
        .filter((c) => c.participantId !== participantId)
        .concat(
          portions.map((p) => ({
            id: randomUUID(),
            itemId: p.itemId,
            participantId,
            numerator: p.numerator,
            denominator: p.denominator,
          })),
        )
      return { result: LocalFileStore.state(db, billId), save: true }
    })
  }

  async ping(): Promise<void> {
    await this.run(() => ({ result: undefined, save: false }))
  }
}
