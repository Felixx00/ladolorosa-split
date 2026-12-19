import { useCallback, useEffect, useRef, useState } from 'react'
import type { BillState } from '../../shared/types'
import { ApiRequestError, api } from '../api'

/** Focus, visibility and "back online" often fire together: one fetch is enough */
const AUTO_MIN_GAP_MS = 5000

export type BillLoadError = 'not_found' | 'error'

export interface UseBill {
  state: BillState | null
  /** Set only when there is no data to show (first load failed) */
  loadError: BillLoadError | null
  /** True when the last fetch failed but we still show the last known data */
  reconnecting: boolean
  /** True while a fetch is in flight */
  refreshing: boolean
  /** Time (ms) of the last state received from the server, 0 before the first */
  updatedAt: number
  /** Fetch now. `auto` fetches are skipped if one ran in the last few seconds. */
  refresh: (opts?: { auto?: boolean }) => void
  /** Apply a BillState returned by a mutation right away */
  apply: (state: BillState) => void
}

/**
 * Loads a bill and refreshes it when the page regains focus or visibility.
 * No timer here: callers decide when else to fetch (to stay well inside free
 * hosting limits). Responses that started before a newer state was applied
 * are dropped, so a slow fetch can never overwrite the result of the user's
 * own save.
 */
export function useBill(id: string): UseBill {
  const [state, setState] = useState<BillState | null>(null)
  const [loadError, setLoadError] = useState<BillLoadError | null>(null)
  const [reconnecting, setReconnecting] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [updatedAt, setUpdatedAt] = useState(0)

  const seq = useRef(0)
  const appliedSeq = useRef(0)
  const hasData = useRef(false)
  const inFlight = useRef(0)
  const lastStart = useRef(0)
  /** Set once the server says the bill does not exist: stop fetching */
  const gone = useRef(false)

  const received = useCallback((next: BillState) => {
    hasData.current = true
    setState(next)
    setLoadError(null)
    setReconnecting(false)
    setUpdatedAt(Date.now())
  }, [])

  const apply = useCallback(
    (next: BillState) => {
      seq.current += 1
      appliedSeq.current = seq.current
      received(next)
    },
    [received],
  )

  const refresh = useCallback(
    (opts: { auto?: boolean } = {}) => {
      if (gone.current) return
      const now = Date.now()
      if (opts.auto && (inFlight.current > 0 || now - lastStart.current < AUTO_MIN_GAP_MS)) return
      lastStart.current = now
      seq.current += 1
      const mySeq = seq.current
      inFlight.current += 1
      setRefreshing(true)
      api
        .getBill(id)
        .then(
          (next) => {
            if (mySeq < appliedSeq.current) return
            appliedSeq.current = mySeq
            received(next)
          },
          (err: unknown) => {
            if (mySeq < appliedSeq.current) return
            const notFound = err instanceof ApiRequestError && err.code === 'not_found'
            if (notFound) {
              // The bill is gone (or never existed): no point keeping stale data.
              hasData.current = false
              gone.current = true
              setState(null)
              setLoadError('not_found')
            } else if (hasData.current) {
              setReconnecting(true)
            } else {
              setLoadError('error')
            }
          },
        )
        .finally(() => {
          inFlight.current -= 1
          if (inFlight.current === 0) setRefreshing(false)
        })
    },
    [id, received],
  )

  useEffect(() => {
    // Callers mount a fresh instance per bill id (key={id}), so no reset is needed here.
    // 'auto' so a remount (React StrictMode in dev) does not fetch twice
    refresh({ auto: true })
    const onBack = () => {
      if (document.visibilityState === 'visible') refresh({ auto: true })
    }
    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('focus', onBack)
    window.addEventListener('online', onBack)
    return () => {
      document.removeEventListener('visibilitychange', onBack)
      window.removeEventListener('focus', onBack)
      window.removeEventListener('online', onBack)
    }
  }, [refresh])

  return { state, loadError, reconnecting, refreshing, updatedAt, refresh, apply }
}
