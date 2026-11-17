import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { BillState, UpdateBillInput } from '../../shared/types'
import { ApiRequestError, api } from '../api'
import type { BillEditorValues } from '../components/BillEditor'
import { BillEditor } from '../components/BillEditor'
import { ArrowLeftIcon } from '../components/Icons'
import { btnPrimary, LoadingScreen, MessageScreen } from '../components/ui'

export function EditBill() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  // Load once (no polling): we don't want the form to change under the user's fingers
  const [state, setState] = useState<BillState | null>(null)
  const [loadError, setLoadError] = useState<'not_found' | 'error' | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api.getBill(id).then(
      (s) => !cancelled && setState(s),
      (err: unknown) => {
        if (cancelled) return
        setLoadError(err instanceof ApiRequestError && err.code === 'not_found' ? 'not_found' : 'error')
      },
    )
    return () => {
      cancelled = true
    }
  }, [id, attempt])

  const initial = useMemo<BillEditorValues | null>(() => {
    if (!state) return null
    return {
      title: state.bill.title,
      currency: state.bill.currency,
      extraCents: state.bill.extraCents,
      items: [...state.items]
        .sort((a, b) => a.position - b.position)
        .map((it) => ({ id: it.id, name: it.name, quantity: it.quantity, unitPriceCents: it.unitPriceCents })),
    }
  }, [state])

  const claimedUnits = useMemo(() => {
    const map: Record<string, number[]> = {}
    for (const c of state?.claims ?? []) (map[c.itemId] ??= []).push(c.unit)
    return map
  }, [state])

  if (loadError === 'not_found') return <MessageScreen title="Bill not found" text="The link may be wrong, or the bill was deleted." />
  if (loadError === 'error') {
    return (
      <MessageScreen title="Couldn’t load the bill" text="Check your connection and try again.">
        <button type="button" className={btnPrimary} onClick={() => {
            setLoadError(null)
            setAttempt((a) => a + 1)
          }}
        >
          Try again
        </button>
      </MessageScreen>
    )
  }
  if (!state || !initial) return <LoadingScreen label="Loading bill…" />

  async function save(values: BillEditorValues) {
    if (!state) return
    setSaving(true)
    setSaveError(null)
    try {
      await api.replaceItems(id, values.items)
      const patch: UpdateBillInput = {}
      if (values.title !== state.bill.title) patch.title = values.title
      if (values.currency !== state.bill.currency) patch.currency = values.currency
      if (values.extraCents !== state.bill.extraCents) patch.extraCents = values.extraCents
      if (Object.keys(patch).length > 0) await api.updateBill(id, patch)
      navigate(`/b/${id}`)
    } catch (err) {
      setSaveError(
        err instanceof ApiRequestError && err.code !== 'network' && err.code !== 'unknown'
          ? err.message
          : 'Couldn’t save. Check your connection and try again.',
      )
      setSaving(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col gap-5 px-4 pt-4 pb-10">
      <div className="flex items-center gap-1">
        <Link to={`/b/${id}`} className="-ml-3 inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-emerald-700 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-600" aria-label="Back to the bill">
          <ArrowLeftIcon />
        </Link>
        <h1 className="text-xl font-bold">Edit bill</h1>
      </div>
      <BillEditor initial={initial} claimedUnits={claimedUnits} submitLabel="Save" busy={saving} error={saveError} onSubmit={save} />
      <Link to={`/b/${id}`} className="inline-flex min-h-11 items-center self-center px-3 font-medium text-slate-600 hover:underline">
        Cancel
      </Link>
    </main>
  )
}
