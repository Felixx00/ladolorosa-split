import { useCallback, useState } from 'react'
import type { BillState, ClaimInput, Item, SplitResult } from '../../shared/types'
import { BottomSheet } from '../components/BottomSheet'
import { CheckIcon, MinusIcon, PlusIcon, UsersIcon } from '../components/Icons'
import { btnSecondary, Spinner } from '../components/ui'
import {
  claimantsByUnit,
  eachCents,
  freeUnitCount,
  joinNames,
  lowestFreeUnit,
  namesFor,
  unitShares,
} from './model'

export interface ClaimActions {
  /** Keys of the controls whose request is in flight */
  pending: ReadonlySet<string>
  /** Add (on=true) or remove a claim. `key` identifies the control to disable meanwhile. */
  setClaim: (claim: ClaimInput, on: boolean, key: string) => void
}

interface Ctx {
  state: BillState
  me: string
  fmt: (cents: number) => string
  nameOf: (id: string) => string
  shares: Map<string, Map<string, number>>
  actions: ClaimActions
}

interface Props {
  state: BillState
  split: SplitResult
  me: string
  fmt: (cents: number) => string
  actions: ClaimActions
}

export function ClaimsTab({ state, split, me, fmt, actions }: Props) {
  const [sheetItemId, setSheetItemId] = useState<string | null>(null)
  const closeSheet = useCallback(() => setSheetItemId(null), [])

  const names = new Map(state.participants.map((p) => [p.id, p.name]))
  const nameOf = (id: string) => names.get(id) ?? 'Someone'
  const ctx: Ctx = { state, me, fmt, nameOf, shares: unitShares(split), actions }

  const myLines = split.participants.find((p) => p.participantId === me)?.lines ?? []
  const myCentsFor = (itemId: string) => myLines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.cents, 0)

  const items = [...state.items].sort((a, b) => a.position - b.position)
  const sheetItem = items.find((i) => i.id === sheetItemId) ?? null

  if (items.length === 0) {
    return <p className="rounded-2xl bg-white p-6 text-center text-slate-500">This bill has no items yet. Tap Edit to add some.</p>
  }

  return (
    <>
      <p className="px-1 text-sm text-slate-500">Tap what you had. Shared something? Use “Shared”.</p>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id}>
            {item.quantity === 1 ? (
              <SingleItemCard item={item} ctx={ctx} myCents={myCentsFor(item.id)} onOpenSheet={() => setSheetItemId(item.id)} />
            ) : (
              <MultiItemCard item={item} ctx={ctx} myCents={myCentsFor(item.id)} onOpenSheet={() => setSheetItemId(item.id)} />
            )}
          </li>
        ))}
      </ul>
      <BottomSheet
        open={sheetItem !== null}
        title={sheetItem?.name ?? ''}
        subtitle={sheetItem ? sheetSubtitle(sheetItem, ctx) : undefined}
        onClose={closeSheet}
      >
        {sheetItem && (sheetItem.quantity === 1 ? <SinglePeopleList item={sheetItem} ctx={ctx} /> : <SharedGroups item={sheetItem} ctx={ctx} />)}
      </BottomSheet>
    </>
  )
}

function sheetSubtitle(item: Item, ctx: Ctx): string {
  if (item.quantity === 1) return `${ctx.fmt(item.unitPriceCents)} · tick everyone who had it`
  const free = freeUnitCount(item, claimantsByUnit(ctx.state, item.id))
  return `${item.quantity} × ${ctx.fmt(item.unitPriceCents)} · ${free} of ${item.quantity} left`
}

const claimKey = (itemId: string, unit: number, pid: string) => `${itemId}:${unit}:${pid}`

// ---------- Quantity 1 ----------

function SingleItemCard({ item, ctx, myCents, onOpenSheet }: { item: Item; ctx: Ctx; myCents: number; onOpenSheet: () => void }) {
  const { me, fmt, actions } = ctx
  const claimants = claimantsByUnit(ctx.state, item.id).get(0) ?? []
  const mine = claimants.includes(me)
  const key = claimKey(item.id, 0, me)
  const busy = actions.pending.has(key)
  const each = claimants.length > 0 ? eachCents(item, 0, claimants.length, ctx.shares) : null

  return (
    <div
      className={`overflow-hidden rounded-2xl border-2 bg-white shadow-sm transition-colors ${mine ? 'border-emerald-500' : 'border-transparent'}`}
    >
      <button
        type="button"
        onClick={() => actions.setClaim({ itemId: item.id, unit: 0, participantId: me }, !mine, key)}
        disabled={busy}
        aria-pressed={mine}
        className="flex w-full items-center gap-3 p-4 text-left focus-visible:bg-emerald-50 focus-visible:outline-none disabled:opacity-70"
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${mine ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300'}`}
          aria-hidden="true"
        >
          {busy ? <Spinner className="h-4 w-4" /> : mine && <CheckIcon className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{item.name}</span>
          <span className="block text-sm text-slate-500">
            {claimants.length === 0
              ? 'Nobody yet'
              : `${joinNames(namesFor(claimants, me, ctx.nameOf))}${claimants.length > 1 && each !== null ? ` · ${fmt(each)} each` : ''}`}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-semibold tabular-nums">{fmt(item.unitPriceCents)}</span>
          {mine && claimants.length > 1 && <span className="block text-sm text-emerald-700 tabular-nums">You {fmt(myCents)}</span>}
        </span>
      </button>
      <div className="flex border-t border-slate-100">
        <button
          type="button"
          onClick={onOpenSheet}
          className="flex min-h-11 flex-1 items-center justify-center gap-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 focus-visible:bg-emerald-50 focus-visible:outline-none"
        >
          <UsersIcon className="h-4 w-4" /> Shared / add someone
        </button>
      </div>
    </div>
  )
}

function SinglePeopleList({ item, ctx }: { item: Item; ctx: Ctx }) {
  const claimants = claimantsByUnit(ctx.state, item.id).get(0) ?? []
  return <PeopleChecklist item={item} unit={0} claimants={claimants} ctx={ctx} />
}

// ---------- Quantity > 1 ----------

function MultiItemCard({ item, ctx, myCents, onOpenSheet }: { item: Item; ctx: Ctx; myCents: number; onOpenSheet: () => void }) {
  const { me, fmt, actions } = ctx
  const byUnit = claimantsByUnit(ctx.state, item.id)
  const free = freeUnitCount(item, byUnit)
  const freeUnit = lowestFreeUnit(item, byUnit)

  // Units where I'm the only claimant = "I had N of these on my own"
  const mySoloUnits = [...byUnit.entries()].filter(([, ids]) => ids.length === 1 && ids[0] === me).map(([u]) => u)
  const soloCount = mySoloUnits.length

  const plusKey = `${item.id}:plus`
  const minusKey = `${item.id}:minus`
  const busyPlus = actions.pending.has(plusKey)
  const busyMinus = actions.pending.has(minusKey)

  // Summarise who has what, grouping identical sets of people: "You ×2", "Ana & Luis"
  const groups = new Map<string, { ids: string[]; units: number[] }>()
  for (const [u, ids] of [...byUnit.entries()].sort((a, b) => a[0] - b[0])) {
    const k = [...ids].sort().join('|')
    const g = groups.get(k)
    if (g) g.units.push(u)
    else groups.set(k, { ids, units: [u] })
  }

  return (
    <div className={`rounded-2xl border-2 bg-white p-4 shadow-sm ${myCents > 0 ? 'border-emerald-500' : 'border-transparent'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{item.name}</h3>
          <p className="text-sm text-slate-500 tabular-nums">
            {item.quantity} × {fmt(item.unitPriceCents)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`text-sm font-medium ${free === 0 ? 'text-slate-400' : 'text-amber-700'}`}>
            {free === 0 ? 'All taken' : `${free} of ${item.quantity} left`}
          </p>
          {myCents > 0 && <p className="text-sm font-semibold text-emerald-700 tabular-nums">You {fmt(myCents)}</p>}
        </div>
      </div>

      {groups.size > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm text-slate-600">
          {[...groups.values()].map((g) => (
            <li key={g.ids.join('|')}>
              {joinNames(namesFor(g.ids, me, ctx.nameOf))}
              {g.units.length > 1 && ` ×${g.units.length}`}
              {g.ids.length > 1 && ` · ${fmt(eachCents(item, g.units[0], g.ids.length, ctx.shares))} each`}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex items-center gap-2">
        <div className="flex flex-1 items-center gap-2">
          <div className="flex items-center rounded-xl border border-slate-300" role="group" aria-label={`How many ${item.name} you had on your own`}>
            <button
              type="button"
              onClick={() => {
                const unit = mySoloUnits[mySoloUnits.length - 1]
                if (unit !== undefined) actions.setClaim({ itemId: item.id, unit, participantId: me }, false, minusKey)
              }}
              disabled={soloCount === 0 || busyMinus || busyPlus}
              className="inline-flex h-12 w-12 items-center justify-center rounded-l-xl text-slate-700 hover:bg-slate-50 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-emerald-600"
              aria-label="One less for me"
            >
              {busyMinus ? <Spinner className="h-4 w-4" /> : <MinusIcon />}
            </button>
            <span className="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite">
              {soloCount}
            </span>
            <button
              type="button"
              onClick={() => {
                if (freeUnit !== null) actions.setClaim({ itemId: item.id, unit: freeUnit, participantId: me }, true, plusKey)
              }}
              disabled={freeUnit === null || busyPlus || busyMinus}
              className="inline-flex h-12 w-12 items-center justify-center rounded-r-xl text-slate-700 hover:bg-slate-50 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-emerald-600"
              aria-label="One more for me"
            >
              {busyPlus ? <Spinner className="h-4 w-4" /> : <PlusIcon />}
            </button>
          </div>
          <span className="text-sm leading-tight text-slate-500">just me</span>
        </div>
        <button type="button" onClick={onOpenSheet} className={`${btnSecondary} min-h-12 px-4 text-sm`}>
          <UsersIcon className="h-4 w-4" /> Shared
        </button>
      </div>
      {free === 0 && <p className="mt-2 text-xs text-slate-500">None left to take. Use “Shared” to join someone.</p>}
    </div>
  )
}

function SharedGroups({ item, ctx }: { item: Item; ctx: Ctx }) {
  const { me, fmt, actions } = ctx
  const [expanded, setExpanded] = useState<number | null>(null)
  const byUnit = claimantsByUnit(ctx.state, item.id)
  const units = [...byUnit.keys()].sort((a, b) => a - b)
  const freeUnit = lowestFreeUnit(item, byUnit)
  const newKey = `${item.id}:new`

  return (
    <div className="flex flex-col gap-3">
      {units.length === 0 && <p className="text-sm text-slate-500">Nobody has claimed this yet.</p>}
      {units.map((unit, idx) => {
        const ids = byUnit.get(unit) ?? []
        const mine = ids.includes(me)
        const key = claimKey(item.id, unit, me)
        const busy = actions.pending.has(key)
        const each = eachCents(item, unit, ids.length, ctx.shares)
        const isOpen = expanded === unit
        return (
          <div key={unit} className={`rounded-2xl border p-3 ${mine ? 'border-emerald-500 bg-emerald-50/50' : 'border-slate-200'}`}>
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{joinNames(namesFor(ids, me, ctx.nameOf))}</p>
                <p className="text-sm text-slate-500 tabular-nums">
                  {ids.length > 1 ? `${fmt(each)} each` : `${fmt(each)} · alone`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => actions.setClaim({ itemId: item.id, unit, participantId: me }, !mine, key)}
                disabled={busy}
                className={`inline-flex min-h-11 min-w-20 items-center justify-center gap-1 rounded-xl px-3 font-semibold focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-60 ${mine ? 'border border-slate-300 bg-white text-slate-700' : 'bg-emerald-600 text-white'}`}
              >
                {busy && <Spinner className="h-4 w-4" />}
                {mine ? 'Leave' : 'Join'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(isOpen ? null : unit)}
              aria-expanded={isOpen}
              className="mt-1 min-h-11 text-sm font-medium text-emerald-700 hover:underline focus-visible:outline-2 focus-visible:outline-emerald-600"
            >
              {isOpen ? 'Hide people' : 'Add or remove people'}
            </button>
            {isOpen && (
              <div className="mt-1">
                <PeopleChecklist item={item} unit={unit} claimants={ids} ctx={ctx} labelPrefix={`Share ${idx + 1}`} />
              </div>
            )}
          </div>
        )
      })}

      <button
        type="button"
        onClick={() => {
          if (freeUnit === null) return
          setExpanded(freeUnit)
          actions.setClaim({ itemId: item.id, unit: freeUnit, participantId: me }, true, newKey)
        }}
        disabled={freeUnit === null || actions.pending.has(newKey)}
        className={`${btnSecondary} w-full`}
      >
        {actions.pending.has(newKey) ? <Spinner /> : <PlusIcon />} Start a new share
      </button>
      {freeUnit === null && (
        <p className="text-center text-sm text-slate-500">All {item.quantity} are taken — join a share above.</p>
      )}
    </div>
  )
}

// ---------- Shared: tick people on one unit ----------

function PeopleChecklist({
  item,
  unit,
  claimants,
  ctx,
  labelPrefix,
}: {
  item: Item
  unit: number
  claimants: string[]
  ctx: Ctx
  labelPrefix?: string
}) {
  const { me, actions } = ctx
  const people = [...ctx.state.participants].sort((a, b) =>
    a.id === me ? -1 : b.id === me ? 1 : a.name.localeCompare(b.name),
  )
  return (
    <ul className="flex flex-col" aria-label={labelPrefix ? `${labelPrefix}: people` : 'People'}>
      {people.map((p) => {
        const checked = claimants.includes(p.id)
        const key = claimKey(item.id, unit, p.id)
        const busy = actions.pending.has(key)
        return (
          <li key={p.id}>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-1 hover:bg-slate-50">
              <input
                type="checkbox"
                className="h-5 w-5 accent-emerald-600"
                checked={checked}
                disabled={busy}
                onChange={() => actions.setClaim({ itemId: item.id, unit, participantId: p.id }, !checked, key)}
              />
              <span className="flex-1">{p.id === me ? `${p.name} (you)` : p.name}</span>
              {busy && <Spinner className="h-4 w-4 text-slate-400" />}
            </label>
          </li>
        )
      })}
    </ul>
  )
}
