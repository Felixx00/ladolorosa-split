import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { BillState, UpdateBillInput } from '../../shared/types'
import { ApiRequestError, api } from '../api'
import type { BillEditorValues } from '../components/BillEditor'
import { BillEditor } from '../components/BillEditor'
import { ArrowLeftIcon } from '../components/Icons'
import { btnGhost, btnPrimary, LoadingScreen, MessageScreen } from '../components/ui'
import type { Frac } from '../fraction'
import { frac } from '../fraction'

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

  const claimedPortions = useMemo(() => {
    const map: Record<string, Frac[]> = {}
    for (const c of state?.claims ?? []) (map[c.itemId] ??= []).push(frac(c.numerator, c.denominator))
    return map
  }, [state])

  if (loadError === 'not_found') return <MessageScreen title="No encontramos la cuenta" text="Puede que el enlace esté mal o que la cuenta se haya borrado." />
  if (loadError === 'error') {
    return (
      <MessageScreen title="No se pudo cargar la cuenta" text="Revisa tu conexión y vuelve a intentarlo.">
        <button type="button" className={btnPrimary} onClick={() => {
            setLoadError(null)
            setAttempt((a) => a + 1)
          }}
        >
          Reintentar
        </button>
      </MessageScreen>
    )
  }
  if (!state || !initial) return <LoadingScreen label="Cargando la cuenta…" />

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
          : 'No se pudo guardar. Revisa tu conexión y vuelve a intentarlo.',
      )
      setSaving(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col gap-5 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-1">
        <Link to={`/b/${id}`} className={`${btnGhost} -ml-2 px-0`} aria-label="Volver a la cuenta">
          <ArrowLeftIcon />
        </Link>
        <div className="min-w-0">
          <h1 className="font-display text-2xl leading-tight font-semibold tracking-tight">Editar cuenta</h1>
          <p className="truncate text-sm text-ink-muted">{state.bill.title}</p>
        </div>
      </div>
      <BillEditor initial={initial} claimedPortions={claimedPortions} submitLabel="Guardar cambios" busy={saving} error={saveError} onSubmit={save} />
      <Link
        to={`/b/${id}`}
        className="press inline-flex min-h-11 items-center self-center rounded-control px-4 font-semibold text-ink-soft hover:bg-sunken focus-visible:outline-2 focus-visible:outline-primary"
      >
        Cancelar
      </Link>
    </main>
  )
}
