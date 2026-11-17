import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { computeSplit } from '../../shared/split'
import type { BillState, ClaimInput } from '../../shared/types'
import { ApiRequestError, api } from '../api'
import type { ClaimActions } from '../bill/ClaimsTab'
import { ClaimsTab } from '../bill/ClaimsTab'
import { NamePicker } from '../bill/NamePicker'
import { SummaryTab } from '../bill/SummaryTab'
import { Avatar } from '../components/Avatar'
import { ArrowLeftIcon, PencilIcon, ShareIcon } from '../components/Icons'
import { btnGhost, btnPrimary, LoadingScreen, MessageScreen } from '../components/ui'
import { useBill } from '../hooks/useBill'
import { formatMoney } from '../money'
import { getMyParticipantId, rememberBill, setMyParticipantId } from '../storage'

type Tab = 'mine' | 'summary'

export function BillPage() {
  const { id = '' } = useParams()
  // Fresh state per bill id
  return <BillLoader key={id} id={id} />
}

function BillLoader({ id }: { id: string }) {
  const { state, loadError, reconnecting, refresh, apply } = useBill(id)

  if (loadError === 'not_found') {
    return <MessageScreen title="No encontramos la cuenta" text="Puede que el enlace esté mal o que la cuenta se haya borrado." />
  }
  if (loadError === 'error') {
    return (
      <MessageScreen title="No se pudo cargar la cuenta" text="Revisa tu conexión y vuelve a intentarlo.">
        <button type="button" className={btnPrimary} onClick={refresh}>
          Reintentar
        </button>
      </MessageScreen>
    )
  }
  if (!state) return <LoadingScreen label="Cargando la cuenta…" />

  return <BillView state={state} reconnecting={reconnecting} refresh={refresh} apply={apply} />
}

interface ViewProps {
  state: BillState
  reconnecting: boolean
  refresh: () => void
  apply: (s: BillState) => void
}

function BillView({ state, reconnecting, refresh, apply }: ViewProps) {
  const billId = state.bill.id
  const [storedMe, setStoredMe] = useState<string | null>(() => getMyParticipantId(billId))
  const [tab, setTab] = useState<Tab>('mine')
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set())
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)

  const fmt = useCallback((c: number) => formatMoney(c, state.bill.currency), [state.bill.currency])
  const split = useMemo(() => computeSplit(state), [state])

  // "Me" only counts if that participant still exists on the bill
  const me = storedMe && state.participants.some((p) => p.id === storedMe) ? storedMe : null

  useEffect(() => {
    rememberBill(billId, state.bill.title)
  }, [billId, state.bill.title])

  const showToast = useCallback((text: string) => setToast((t) => ({ text, n: (t?.n ?? 0) + 1 })), [])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2500)
    return () => window.clearTimeout(timer)
  }, [toast])

  // Track in-flight keys in a ref too, so a double tap in the same frame is ignored
  const inFlight = useRef(new Set<string>())
  const setClaim = useCallback(
    (claim: ClaimInput, on: boolean, key: string) => {
      if (inFlight.current.has(key)) return
      inFlight.current.add(key)
      setPending(new Set(inFlight.current))
      const request = on ? api.addClaim(billId, claim) : api.removeClaim(billId, claim)
      request
        .then(apply, (err: unknown) => {
          showToast(
            err instanceof ApiRequestError && err.code === 'network'
              ? 'Parece que no tienes conexión. Vuelve a intentarlo.'
              : 'No se pudo guardar. Vuelve a intentarlo.',
          )
          refresh()
        })
        .finally(() => {
          inFlight.current.delete(key)
          setPending(new Set(inFlight.current))
        })
    },
    [billId, apply, refresh, showToast],
  )
  const actions: ClaimActions = { pending, setClaim }

  function chooseMe(participantId: string | null) {
    setMyParticipantId(billId, participantId)
    setStoredMe(participantId)
  }

  async function join(name: string) {
    setJoining(true)
    setJoinError(null)
    try {
      const participant = await api.addParticipant(billId, name)
      // Load the bill with the new participant before switching, so the gate doesn't flash
      apply(await api.getBill(billId))
      chooseMe(participant.id)
    } catch {
      setJoinError('No has podido unirte. Revisa tu conexión y vuelve a intentarlo.')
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
  const myTotals = split.participants.find((p) => p.participantId === me)
  const showPayBar = Boolean(me && tab === 'mine' && myTotals)

  // How much of the bill total (extras included) is covered, so the numbers
  // match the header total and the Summary tab.
  const unclaimedCents = split.remainingCents
  const claimedCents = split.assignedCents
  const claimedPct = split.billTotalCents > 0 ? Math.min(100, Math.max(0, (claimedCents / split.billTotalCents) * 100)) : 0
  const allClaimed = state.items.length > 0 && split.unclaimed.length === 0

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-line bg-page/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex max-w-md items-center gap-1 px-2 pt-2 pb-1.5">
          <Link to="/" className={btnGhost} aria-label="Inicio">
            <ArrowLeftIcon />
          </Link>
          <div className="min-w-0 flex-1 px-1">
            <h1 className="truncate font-display text-xl leading-tight font-semibold tracking-tight">{state.bill.title}</h1>
            <p className="money truncate text-sm text-ink-muted">
              Total: <span className="font-semibold text-ink-soft">{fmt(split.billTotalCents)}</span>
            </p>
          </div>
          <Link to={`/b/${billId}/edit`} className={`${btnGhost} px-0`} aria-label="Editar cuenta">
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
              aria-valuenow={Math.round(claimedPct)}
              aria-valuetext={`${fmt(claimedCents)} de ${fmt(split.billTotalCents)} asignados`}
            >
              <div
                className={`h-full rounded-full transition-[width,background-color] duration-500 ease-out ${allClaimed ? 'bg-ok' : 'bg-primary'}`}
                style={{ width: `${claimedPct}%` }}
              />
            </div>
            <p className="money mt-1 flex justify-between gap-2 text-xs text-ink-muted">
              <span>
                <span className="font-semibold text-ink-soft">{fmt(claimedCents)}</span> de {fmt(split.billTotalCents)} asignados
              </span>
              {allClaimed ? (
                <span className="font-semibold text-ok-ink">Todo asignado</span>
              ) : (
                <span className="font-semibold text-due-ink">{fmt(unclaimedCents)} por asignar</span>
              )}
            </p>
          </div>
        )}
        {reconnecting && (
          <p className="bg-due-soft px-4 py-1 text-center text-xs font-semibold text-due-ink" role="status">
            Reconectando…
          </p>
        )}
      </header>

      <main
        className={`mx-auto flex max-w-md flex-col gap-4 px-4 pt-4 ${showPayBar ? 'pb-[calc(8rem+env(safe-area-inset-bottom))]' : 'pb-[max(2.5rem,env(safe-area-inset-bottom))]'}`}
      >
        {!me ? (
          <NamePicker
            participants={state.participants}
            busy={joining}
            error={joinError}
            onJoin={join}
            onPick={(pid) => chooseMe(pid)}
          />
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 pl-1 text-sm">
              <span className="flex min-w-0 items-center gap-2 text-ink-soft">
                {myName && <Avatar name={myName} isMe size="sm" />}
                <span className="truncate">
                  Eres <strong className="font-semibold text-ink">{myName}</strong>
                </span>
              </span>
              <button
                type="button"
                onClick={() => chooseMe(null)}
                className="press min-h-11 shrink-0 rounded-control px-2.5 font-semibold text-primary hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-primary"
              >
                ¿No eres tú?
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
                  className={`press min-h-11 rounded-control font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${tab === value ? 'bg-paper text-ink shadow-card' : 'text-ink-muted hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="flex flex-col gap-3">
              {tab === 'mine' ? (
                <ClaimsTab state={state} split={split} me={me} fmt={fmt} actions={actions} />
              ) : (
                <SummaryTab split={split} me={me} extraCents={state.bill.extraCents} fmt={fmt} />
              )}
            </div>
          </>
        )}
      </main>

      {showPayBar && myTotals && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="pointer-events-auto mx-auto flex max-w-md animate-rise items-center justify-between gap-3 rounded-card bg-ink px-4 py-3 text-page shadow-raised">
            <div className="money min-w-0 text-xs leading-relaxed text-page/70">
              {state.bill.extraCents !== 0 ? (
                <>
                  Artículos {fmt(myTotals.itemsCents)}
                  <br />
                  {myTotals.extraCents < 0 ? 'Descuento' : 'Extras'} {fmt(myTotals.extraCents)}
                </>
              ) : (
                <>Tu parte</>
              )}
            </div>
            <p className="flex items-baseline gap-2 text-right" aria-live="polite">
              <span className="text-sm font-semibold text-page/80">Pagas</span>
              <span key={myTotals.totalCents} className="money inline-block animate-rise font-display text-[1.75rem] leading-none font-semibold">
                {fmt(myTotals.totalCents)}
              </span>
            </p>
          </div>
        </div>
      )}

      <div
        aria-live="polite"
        className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 ${showPayBar ? 'bottom-[calc(6.25rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(1.5rem+env(safe-area-inset-bottom))]'}`}
      >
        {toast && (
          <p key={toast.n} className="animate-rise rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-page shadow-raised">
            {toast.text}
          </p>
        )}
      </div>
    </div>
  )
}
