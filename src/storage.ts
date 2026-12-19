// Per-device memory: recent bills and "who am I" per bill. Everything in localStorage.

const RECENT_KEY = 'billSplitter.recent'
const ME_PREFIX = 'billSplitter.me.'
const MAX_RECENT = 20

export interface RecentBill {
  id: string
  title: string
  /** ISO date of the last time this device created/opened it */
  date: string
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // ignore: storage unavailable
  }
}

export function getRecentBills(): RecentBill[] {
  try {
    const parsed: unknown = JSON.parse(read(RECENT_KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as RecentBill[]).filter((b) => b && typeof b.id === 'string') : []
  } catch {
    return []
  }
}

export function rememberBill(id: string, title: string): void {
  const rest = getRecentBills().filter((b) => b.id !== id)
  const next = [{ id, title, date: new Date().toISOString() }, ...rest].slice(0, MAX_RECENT)
  write(RECENT_KEY, JSON.stringify(next))
}

export function getMyParticipantId(billId: string): string | null {
  return read(ME_PREFIX + billId)
}

export function setMyParticipantId(billId: string, participantId: string | null): void {
  write(ME_PREFIX + billId, participantId)
}

// ---------- Unsaved "Lo mío" drafts, per (bill, participant) ----------

const DRAFT_PREFIX = 'billSplitter.draft.'

/** itemId -> [numerator, denominator] */
export type StoredDraft = Record<string, [number, number]>

const draftKey = (billId: string, participantId: string) => `${DRAFT_PREFIX}${billId}.${participantId}`

export function getDraft(billId: string, participantId: string): StoredDraft | null {
  try {
    const parsed: unknown = JSON.parse(read(draftKey(billId, participantId)) ?? 'null')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const out: StoredDraft = {}
    for (const [itemId, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isSafeInteger(x) && (x as number) >= 0)) {
        out[itemId] = [v[0] as number, v[1] as number]
      }
    }
    return out
  } catch {
    return null
  }
}

/** Pass null to forget the draft (saved or discarded) */
export function setDraft(billId: string, participantId: string, draft: StoredDraft | null): void {
  write(draftKey(billId, participantId), draft === null ? null : JSON.stringify(draft))
}
