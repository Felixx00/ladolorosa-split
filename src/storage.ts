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
