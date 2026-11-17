import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { computeSplit } from '../../shared/split'
import type { BillState, ClaimInput } from '../../shared/types'
import { ApiRequestError, api } from '../api'
import type { ClaimActions } from '../bill/ClaimsTab'
import { ClaimsTab } from '../bill/ClaimsTab'
import { NamePicker } from '../bill/NamePicker'
import { SummaryTab } from '../bill/SummaryTab'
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
    return <MessageScreen title="Bill not found" text="The link may be wrong, or the bill was deleted." />
  }
  if (loadError === 'error') {
    return (
      <MessageScreen title="Couldn’t load the bill" text="Check your connection and try again.">
        <button type="button" className={btnPrimary} onClick={refresh}>
          Try again
        </button>
      </MessageScreen>
    )
  }
  if (!state) return <LoadingScreen label="Loading bill…" />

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
              ? 'You seem to be offline. Try again.'
              : 'Couldn’t save that. Try again.',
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
      setJoinError('Couldn’t join. Check your connection and try again.')
    } finally {
      setJoining(false)
    }
  }

  async function share() {
    const url = window.location.href.replace(/\/edit\/?$/, '')
    if (navigator.share) {
      try {
        await navigator.share({ title: state.bill.title, text: `Split “${state.bill.title}”: pick what you had`, url })
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        // otherwise fall back to copying
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      showToast('Link copied')
    } catch {
      try {
        window.prompt('Copy this link:', url)
      } catch {
        showToast('Copy the link from the address bar')
      }
    }
  }

  const myName = state.participants.find((p) => p.id === me)?.name
  const myTotals = split.participants.find((p) => p.participantId === me)

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center gap-1 px-2 py-2">
          <Link to="/" className={btnGhost} aria-label="Home">
            <ArrowLeftIcon />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg leading-tight font-bold">{state.bill.title}</h1>
            <p className="text-sm text-slate-500 tabular-nums">Total {fmt(split.billTotalCents)}</p>
          </div>
          <Link to={`/b/${billId}/edit`} className={btnGhost} aria-label="Edit bill">
            <PencilIcon />
          </Link>
          <button type="button" onClick={share} className={btnGhost}>
            <ShareIcon /> Share
          </button>
        </div>
        {reconnecting && (
          <p className="bg-amber-100 px-4 py-1 text-center text-xs font-medium text-amber-900" role="status">
            Reconnecting…
          </p>
        )}
      </header>

      <main className={`mx-auto flex max-w-md flex-col gap-4 px-4 pt-4 ${me && tab === 'mine' ? 'pb-32' : 'pb-10'}`}>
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
            <div className="flex items-center justify-between gap-2 px-1 text-sm">
              <span className="text-slate-600">
                You’re <strong className="text-slate-900">{myName}</strong>
              </span>
              <button
                type="button"
                onClick={() => chooseMe(null)}
                className="min-h-11 px-2 font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-emerald-600"
              >
                Not you?
              </button>
            </div>

            <div role="tablist" aria-label="Bill views" className="grid grid-cols-2 rounded-2xl bg-slate-200/70 p-1">
              {(
                [
                  ['mine', 'My items'],
                  ['summary', 'Summary'],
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
                  className={`min-h-11 rounded-xl font-semibold focus-visible:outline-2 focus-visible:outline-emerald-600 ${tab === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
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

      {me && tab === 'mine' && myTotals && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="text-sm text-slate-500">
              {state.bill.extraCents !== 0 ? (
                <>
                  Items {fmt(myTotals.itemsCents)}
                  <br />
                  {myTotals.extraCents < 0 ? 'Discount' : 'Extras'} {fmt(myTotals.extraCents)}
                </>
              ) : (
                <>Your share</>
              )}
            </div>
            <p className="text-right text-xl font-bold" aria-live="polite">
              You pay <span className="tabular-nums">{fmt(myTotals.totalCents)}</span>
            </p>
          </div>
        </div>
      )}

      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
        {toast && (
          <p key={toast.n} className="rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-lg">
            {toast.text}
          </p>
        )}
      </div>
    </div>
  )
}
