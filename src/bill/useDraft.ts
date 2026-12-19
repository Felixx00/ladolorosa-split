import { useCallback, useEffect, useMemo, useState } from 'react'
import type { BillState } from '../../shared/types'
import { ApiRequestError, api } from '../api'
import type { Frac } from '../fraction'
import { frac } from '../fraction'
import type { StoredDraft } from '../storage'
import { getDraft, setDraft } from '../storage'
import type { Portions } from './model'
import { fitPortions, samePortions, savedPortions, toPortionInputs, withPortion } from './model'

export type SaveState = 'idle' | 'saving' | 'error'

export interface Draft {
  /** What "Lo mío" shows: my unsaved draft, or my saved claims when there is none */
  portions: Portions
  /** The draft differs from what is saved on the server */
  dirty: boolean
  saveState: SaveState
  setPortion: (itemId: string, value: Frac) => void
  /** One request with all my portions. Resolves true when saved. */
  save: () => Promise<boolean>
  discard: () => void
}

const toStored = (p: Portions): StoredDraft => Object.fromEntries(Object.entries(p).map(([id, f]) => [id, [f.n, f.d]]))
const fromStored = (s: StoredDraft): Portions =>
  Object.fromEntries(Object.entries(s).filter(([, [n, d]]) => n > 0 && d > 0).map(([id, [n, d]]) => [id, frac(n, d)]))

/**
 * "Lo mío" works on a local draft: tapping never calls the API. The draft
 * lives in localStorage per (bill, participant) until it is saved or
 * discarded, and server refreshes never overwrite it.
 */
export function useDraft(
  state: BillState,
  me: string | null,
  apply: (s: BillState) => void,
  notify: (text: string) => void,
): Draft {
  const billId = state.bill.id
  const saved = useMemo(() => (me ? savedPortions(state, me) : {}), [state, me])

  // null = no local changes: show what is saved. Reloaded when the person changes.
  const [local, setLocal] = useState<{ pid: string | null; portions: Portions | null }>(() => ({
    pid: me,
    portions: me ? loadDraft(billId, me) : null,
  }))
  if (local.pid !== me) setLocal({ pid: me, portions: me ? loadDraft(billId, me) : null })
  const draft = local.pid === me ? local.portions : null

  const [saveState, setSaveState] = useState<SaveState>('idle')

  const portions = draft ?? saved
  const dirty = draft !== null && !samePortions(draft, saved)

  // Keep localStorage in step with the draft
  useEffect(() => {
    if (!me) return
    setDraft(billId, me, draft && !samePortions(draft, saved) ? toStored(draft) : null)
  }, [billId, me, draft, saved])

  // The bill may have been edited: drop lines that are gone, clamp portions above
  // the new quantity (adjusted while rendering, told to the user from an effect)
  const [notice, setNotice] = useState<{ text: string; n: number } | null>(null)
  const fit = useMemo(() => fitPortions(state.items, portions), [state.items, portions])
  if (me && (fit.removed > 0 || fit.clamped.length > 0)) {
    setLocal({ pid: me, portions: samePortions(fit.portions, saved) ? null : fit.portions })
    const parts: string[] = []
    if (fit.clamped.length > 0) parts.push(`bajado tu parte de ${fit.clamped.map((n) => `«${n}»`).join(', ')}`)
    if (fit.removed > 0) parts.push(fit.removed === 1 ? 'quitado un artículo que ya no está' : `quitado ${fit.removed} artículos que ya no están`)
    setNotice((cur) => ({ text: `La cuenta ha cambiado: hemos ${parts.join(' y ')}. Revisa y guarda.`, n: (cur?.n ?? 0) + 1 }))
  }
  useEffect(() => {
    if (notice) notify(notice.text)
  }, [notice, notify])

  const setPortion = useCallback(
    (itemId: string, value: Frac) => {
      setLocal((cur) => {
        if (cur.pid !== me) return cur
        const next = withPortion(cur.portions ?? saved, itemId, value)
        return { pid: me, portions: samePortions(next, saved) ? null : next }
      })
    },
    [me, saved],
  )

  const discard = useCallback(() => setLocal({ pid: me, portions: null }), [me])

  const save = useCallback(async () => {
    if (!me) return false
    const sent = portions
    setSaveState('saving')
    try {
      apply(await api.saveClaims(billId, me, toPortionInputs(sent)))
      // Taps made while the request was in flight stay as a new draft
      setLocal((cur) => (cur.pid === me && cur.portions && !samePortions(cur.portions, sent) ? cur : { pid: me, portions: null }))
      setSaveState('idle')
      return true
    } catch (err) {
      setSaveState('error')
      if (err instanceof ApiRequestError && err.code === 'network') notify('Parece que no tienes conexión. Tus cambios siguen aquí: vuelve a intentarlo.')
      else if (err instanceof ApiRequestError && err.code === 'invalid') notify(`No se pudo guardar: ${err.message}`)
      else notify('No se pudo guardar. Tus cambios siguen aquí: vuelve a intentarlo.')
      return false
    }
  }, [apply, billId, me, notify, portions])

  return { portions, dirty, saveState, setPortion, save, discard }
}

function loadDraft(billId: string, me: string): Portions | null {
  const stored = getDraft(billId, me)
  // An empty object is a real draft: "I removed everything"
  return stored ? fromStored(stored) : null
}
