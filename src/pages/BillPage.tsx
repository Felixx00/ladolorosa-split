import type { MouseEvent } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { computeSplit } from '../../shared/split'
import type { BillState } from '../../shared/types'
import { api } from '../api'
import { ClaimsTab } from '../bill/ClaimsTab'
import { withDraft } from '../bill/model'
import { NamePicker } from '../bill/NamePicker'
import { SummaryTab } from '../bill/SummaryTab'
import { useDraft } from '../bill/useDraft'
import { Avatar } from '../components/Avatar'
import { BottomSheet } from '../components/BottomSheet'
import { ArrowLeftIcon, CheckIcon, PencilIcon, ShareIcon, UsersIcon } from '../components/Icons'
import { btnGhost, btnPrimary, btnSecondary, LoadingScreen, MessageScreen, Spinner } from '../components/ui'
import type { UseBill } from '../hooks/useBill'
import { useBill } from '../hooks/useBill'
import { formatMoney } from '../money'
import { getMyParticipantId, rememberBill, setMyParticipantId } from '../storage'

type Tab = 'mine' | 'summary'

/** "Resumen" is the only view that refreshes on a timer, and only while visible */
const SUMMARY_REFRESH_MS = 20_000

const LEAVE_WARNING = 'Aún no has guardado lo tuyo. Los demás no lo verán hasta que pulses «Guardar». ¿Salir igualmente?'

export function BillPage() {
  const { id = '' } = useParams()
  // Fresh state per bill id
  return <BillLoader key={id} id={id} />
}

function BillLoader({ id }: { id: string }) {
  const bill = useBill(id)
  const { state, loadError, refresh } = bill

  if (loadError === 'not_found') {
    return <MessageScreen title="No encontramos la cuenta" text="Puede que el enlace esté mal o que la cuenta se haya borrado." />
  }
  if (loadError === 'error') {
    return (
      <MessageScreen title="No se pudo cargar la cuenta" text="Revisa tu conexión y vuelve a intentarlo.">
        <button type="button" className={btnPrimary} onClick={() => refresh()}>
          Reintentar
        </button>
      </MessageScreen>
    )
  }
  if (!state) return <LoadingScreen label="Cargando la cuenta…" />

  return <BillView state={state} bill={bill} />
}

function BillView({ state, bill }: { state: BillState; bill: UseBill }) {
  const { reconnecting, refreshing, updatedAt, refresh, apply } = bill
  const billId = state.bill.id
  const [storedMe, setStoredMe] = useState<string | null>(() => getMyParticipantId(billId))
  const [tab, setTab] = useState<Tab>('mine')
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)
  /** Choosing someone else to fill in for */
  const [picking, setPicking] = useState(false)
  /** "You have unsaved changes" prompt before switching person */
  const [confirmSwitch, setConfirmSwitch] = useState(false)

  const fmt = useCallback((c: number) => formatMoney(c, state.bill.currency), [state.bill.currency])

  // "Me" only counts if that participant still exists on the bill
  const me = storedMe && state.participants.some((p) => p.id === storedMe) ? storedMe : null

  const showToast = useCallback((text: string) => setToast((t) => ({ text, n: (t?.n ?? 0) + 1 })), [])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), toast.text.length > 60 ? 5000 : 2500)
    return () => window.clearTimeout(timer)
  }, [toast])

  const draft = useDraft(state, me, apply, showToast)

  // Saved split for "Resumen"; live split (my draft in place of my saved claims) for "Lo mío"
  const savedSplit = useMemo(() => computeSplit(state), [state])
  const liveSplit = useMemo(
    () => (me && draft.dirty ? computeSplit(withDraft(state, me, draft.portions)) : savedSplit),
    [state, me, draft.dirty, draft.portions, savedSplit],
  )

  useEffect(() => {
    rememberBill(billId, state.bill.title)
  }, [billId, state.bill.title])

  // Resumen: fetch when it opens, then slowly while it stays on screen. "Lo mío" has no timer.
  useEffect(() => {
    if (tab !== 'summary' || !me) return
    refresh({ auto: true })
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh({ auto: true })
    }, SUMMARY_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [tab, me, refresh])

  // Warn before closing or reloading the page with unsaved portions (the draft also stays in this device)
  useEffect(() => {
    if (!draft.dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [draft.dirty])

  const guardLeave = (e: MouseEvent) => {
    if (draft.dirty && !window.confirm(LEAVE_WARNING)) e.preventDefault()
  }

  function chooseMe(participantId: string | null) {
    setMyParticipantId(billId, participantId)
    setStoredMe(participantId)
  }

  function requestSwitch() {
    if (draft.dirty) setConfirmSwitch(true)
    else setPicking(true)
  }

  async function saveAndSwitch() {
    if (await draft.save()) {
      setConfirmSwitch(false)
      setPicking(true)
    }
  }

  function discardAndSwitch() {
    draft.discard()
    setConfirmSwitch(false)
    setPicking(true)
  }

  async function join(name: string) {
    setJoining(true)
    setJoinError(null)
    try {
      const participant = await api.addParticipant(billId, name)
      // Load the bill with the new participant before switching, so the gate doesn't flash
      apply(await api.getBill(billId))
      chooseMe(participant.id)
      setPicking(false)
      setTab('mine')
    } catch {
      setJoinError('No se ha podido añadir. Revisa tu conexión y vuelve a intentarlo.')
    } finally {
      setJoining(false)
    }
  }

  async function share() {
    const url = window.location.href.replace(/\/edit\/?$/, '')
    if (navigator.share) {
      try {
        await navigator.share({ title: state.bill.title, text: `Dividimos «${state.bill.title}»: marca lo que has tomado`, url })
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        // otherwise fall back to copying
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      showToast('Enlace copiado')
    } catch {
      try {
        window.prompt('Copia este enlace:', url)
      } catch {
        showToast('Copia el enlace desde la barra de direcciones')
      }
    }
  }

  const myName = state.participants.find((p) => p.id === me)?.name
  const nameOf = (id: string) => state.participants.find((p) => p.id === id)?.name ?? 'Alguien'
  const myTotals = liveSplit.participants.find((p) => p.participantId === me)
  const showPayBar = Boolean(me && !picking && tab === 'mine' && myTotals && state.items.length > 0)

  // Header progress: everyone's saved claims plus my draft, extras included,
  // so the numbers match the total above and "Pagas" below.
  const total = liveSplit.billTotalCents
  const assigned = liveSplit.assignedCents
  const remaining = liveSplit.remainingCents
  const anyOver = liveSplit.items.some((i) => i.state === 'over')
  const allExact = state.items.length > 0 && liveSplit.items.every((i) => i.state === 'exact')
  const pct = total > 0 ? Math.min(100, Math.max(0, (assigned / total) * 100)) : 0

  const hasPortions = Object.keys(draft.portions).length > 0
  const saving = draft.saveState === 'saving'
  const saveStatus = saving ? 'Guardando…' : draft.dirty ? 'Cambios sin guardar' : hasPortions ? 'Todo guardado' : 'Marca lo tuyo y guarda'

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-line bg-page/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex max-w-md items-center gap-1 px-2 pt-2 pb-1.5">
          <Link to="/" onClick={guardLeave} className={btnGhost} aria-label="Inicio">
            <ArrowLeftIcon />
          </Link>
          <div className="min-w-0 flex-1 px-1">
            <h1 className="truncate font-display text-xl leading-tight font-semibold tracking-tight">{state.bill.title}</h1>
            <p className="money truncate text-sm text-ink-muted">
              Total: <span className="font-semibold text-ink-soft">{fmt(total)}</span>
            </p>
          </div>
          <Link to={`/b/${billId}/edit`} onClick={guardLeave} className={`${btnGhost} px-0`} aria-label="Editar cuenta">
            <PencilIcon />
          </Link>
          <button type="button" onClick={share} className={`${btnGhost} bg-primary-tint`}>
            <ShareIcon className="h-[1.125rem] w-[1.125rem]" /> Compartir
          </button>
        </div>
        {state.items.length > 0 && (
          <div className="mx-auto max-w-md px-4 pb-2.5">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-sunken"
              role="progressbar"
              aria-label="Asignado hasta ahora"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(pct)}
              aria-valuetext={`${fmt(assigned)} de ${fmt(total)} asignados`}
            >
              <div
                className={`h-full rounded-full transition-[width,background-color] duration-500 ease-out ${anyOver ? 'bg-danger' : allExact ? 'bg-ok' : 'bg-primary'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="money mt-1 flex justify-between gap-2 text-xs text-ink-muted">
              <span>
                <span className="font-semibold text-ink-soft">{fmt(assigned)}</span> de {fmt(total)} asignados
              </span>
              {allExact ? (
                <span className="font-semibold text-ok-ink">Todo asignado</span>
              ) : remaining < 0 ? (
                <span className="font-semibold whitespace-nowrap text-danger">Asignado de más: {fmt(-remaining)}</span>
              ) : anyOver ? (
                // Some lines short, others over: the net amount would mislead
                <span className="font-semibold whitespace-nowrap text-danger">Revisa: hay de más</span>
              ) : (
                <span className="font-semibold whitespace-nowrap text-due-ink">{fmt(remaining)} por asignar</span>
              )}
            </p>
          </div>
        )}
        {reconnecting && (
          <p className="flex items-center justify-center gap-2 bg-due-soft px-4 text-center text-xs font-semibold text-due-ink" role="status">
            Sin conexión: ves lo último que cargamos.
            <button type="button" onClick={() => refresh()} className="min-h-9 rounded-lg px-2 underline focus-visible:outline-2 focus-visible:outline-primary">
              Reintentar
            </button>
          </p>
        )}
      </header>

      <main
        className={`mx-auto flex max-w-md flex-col gap-4 px-4 pt-4 ${showPayBar ? 'pb-[calc(9rem+env(safe-area-inset-bottom))]' : 'pb-[max(2.5rem,env(safe-area-inset-bottom))]'}`}
      >
        {!me || picking ? (
          <NamePicker
            participants={state.participants}
            busy={joining}
            error={joinError}
            onJoin={join}
            onPick={(pid) => {
              chooseMe(pid)
              setPicking(false)
              setTab('mine')
            }}
            switching={me && myName ? { currentId: me, currentName: myName, onCancel: () => setPicking(false) } : undefined}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0 pl-1 text-sm">
              <span className="flex min-w-0 items-center gap-2 text-ink-soft">
                {myName && <Avatar name={myName} isMe size="sm" />}
                <span className="truncate">
                  Eres <strong className="font-semibold text-ink">{myName}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={requestSwitch}
                  className="press -ml-1 min-h-11 shrink-0 rounded-control px-1.5 font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  ¿No eres tú?
                </button>
              </span>
              <button
                type="button"
                onClick={requestSwitch}
                className="press -mr-1 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-control px-2.5 font-semibold text-primary hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-primary"
              >
                <UsersIcon className="h-4 w-4" /> Rellenar por otra persona
              </button>
            </div>

            <div role="tablist" aria-label="Vistas de la cuenta" className="grid grid-cols-2 gap-1 rounded-[1.0625rem] bg-sunken p-1">
              {(
                [
                  ['mine', 'Lo mío'],
                  ['summary', 'Resumen'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  id={`tab-${value}`}
                  aria-selected={tab === value}
                  aria-controls={`panel-${value}`}
                  onClick={() => setTab(value)}
                  className={`press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${tab === value ? 'bg-paper text-ink shadow-card' : 'text-ink-muted hover:text-ink'}`}
                >
                  {label}
                  {value === 'mine' && draft.dirty && (
                    <span className="h-2 w-2 rounded-full bg-due" role="img" aria-label="(sin guardar)" />
                  )}
                </button>
              ))}
            </div>

            <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="flex flex-col gap-3">
              {tab === 'mine' ? (
                <ClaimsTab state={state} split={liveSplit} me={me} portions={draft.portions} setPortion={draft.setPortion} fmt={fmt} />
              ) : (
                <SummaryTab
                  split={savedSplit}
                  me={me}
                  extraCents={state.bill.extraCents}
                  fmt={fmt}
                  nameOf={nameOf}
                  refreshing={refreshing}
                  updatedAt={updatedAt}
                  onRefresh={() => refresh()}
                  unsaved={draft.dirty}
                  onGoToMine={() => setTab('mine')}
                />
              )}
            </div>
          </>
        )}
      </main>

      {showPayBar && myTotals && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="pointer-events-auto mx-auto flex max-w-md animate-rise items-center justify-between gap-3 rounded-card bg-ink py-2.5 pr-2.5 pl-4 text-page shadow-raised">
            <div className="min-w-0">
              <p className="flex items-baseline gap-2">
                <span className="text-sm font-semibold text-page/80">Pagas</span>
                <span key={myTotals.totalCents} className="money inline-block animate-rise font-display text-[1.75rem] leading-none font-semibold">
                  {fmt(myTotals.totalCents)}
                </span>
              </p>
              <p className="money mt-0.5 flex items-center gap-1.5 truncate text-xs text-page/70" aria-live="polite">
                {draft.dirty && !saving && <span className="h-2 w-2 shrink-0 rounded-full bg-due" aria-hidden="true" />}
                {saveStatus}
                {state.bill.extraCents !== 0 && myTotals.extraCents !== 0 && (
                  <span className="truncate">
                    {' '}
                    · {myTotals.extraCents < 0 ? 'descuento' : 'extras'} {fmt(myTotals.extraCents)}
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void draft.save()}
              disabled={!draft.dirty || saving}
              className={`press inline-flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-control px-5 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-page ${
                draft.dirty || saving ? 'bg-page text-ink hover:bg-white' : 'bg-page/10 text-page/75'
              } disabled:cursor-default`}
            >
              {saving ? (
                <>
                  <Spinner className="h-4 w-4" /> Guardando…
                </>
              ) : draft.dirty ? (
                'Guardar'
              ) : hasPortions ? (
                <>
                  <CheckIcon className="h-4 w-4" /> Guardado
                </>
              ) : (
                'Guardar'
              )}
            </button>
          </div>
        </div>
      )}

      <BottomSheet hideDone open={confirmSwitch} title="Tienes cambios sin guardar" subtitle={myName ? `Lo que has marcado para ${myName}` : undefined} onClose={() => setConfirmSwitch(false)}>
        <p className="text-sm text-ink-soft">Guárdalo antes de rellenar por otra persona, o descártalo si no era correcto.</p>
        <div className="mt-4 flex flex-col gap-2.5">
          <button type="button" onClick={() => void saveAndSwitch()} disabled={saving} className={`${btnPrimary} w-full`}>
            {saving && <Spinner />} Guardar y cambiar
          </button>
          <button type="button" onClick={discardAndSwitch} disabled={saving} className={`${btnSecondary} w-full text-danger`}>
            Descartar cambios
          </button>
          <button type="button" onClick={() => setConfirmSwitch(false)} className={`${btnGhost} w-full`}>
            Seguir aquí
          </button>
        </div>
      </BottomSheet>

      <div
        aria-live="polite"
        className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 ${showPayBar ? 'bottom-[calc(6.5rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(1.5rem+env(safe-area-inset-bottom))]'}`}
      >
        {toast && (
          <p key={toast.n} className="max-w-md animate-rise rounded-card bg-ink px-4 py-2.5 text-center text-sm font-semibold text-page shadow-raised">
            {toast.text}
          </p>
        )}
      </div>
    </div>
  )
}
