import { useCallback, useEffect, useRef, useState } from 'react'
import type { BillState } from '../../shared/types'
import { ApiRequestError, api } from '../api'

const POLL_MS = 4000

export type BillLoadError = 'not_found' | 'error'

export interface UseBill {
  state: BillState | null
  /** Set only when there is no data to show (first load failed) */
  loadError: BillLoadError | null
  /** True when the last poll failed but we still show the last known data */
  reconnecting: boolean
  refresh: () => void
  /** Apply a BillState returned by a mutation right away */
  apply: (state: BillState) => void
}

/**
 * Loads a bill and keeps it fresh: polls every 4 s while the tab is visible,
 * refreshes immediately when the tab regains focus. Responses that started
 * before a newer state was applied are dropped, so a slow poll can never
 * overwrite the result of the user's own action.
 */
export function useBill(id: string): UseBill {
  const [state, setState] = useState<BillState | null>(null)
  const [loadError, setLoadError] = useState<BillLoadError | null>(null)
  const [reconnecting, setReconnecting] = useState(false)

  const seq = useRef(0)
  const appliedSeq = useRef(0)
  const hasData = useRef(false)
  /** Set once the server says the bill does not exist: stop polling */
  const gone = useRef(false)

  const apply = useCallback((next: BillState) => {
    seq.current += 1
    appliedSeq.current = seq.current
    hasData.current = true
    setState(next)
    setLoadError(null)
    setReconnecting(false)
  }, [])

  const refresh = useCallback(() => {
    seq.current += 1
    const mySeq = seq.current
    api.getBill(id).then(
      (next) => {
        if (mySeq < appliedSeq.current) return
        appliedSeq.current = mySeq
        hasData.current = true
        setState(next)
        setLoadError(null)
        setReconnecting(false)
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
  }, [id])

  useEffect(() => {
    // Callers mount a fresh instance per bill id (key={id}), so no reset is needed here.
    refresh()

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !gone.current) refresh()
    }, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !gone.current) refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [refresh])

  return { state, loadError, reconnecting, refresh, apply }
}
