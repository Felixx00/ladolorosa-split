import { useCallback, useState } from 'react'
import type { BillState, ClaimInput, Item, SplitResult } from '../../shared/types'
import { Avatar, AvatarStack } from '../components/Avatar'
import { BottomSheet } from '../components/BottomSheet'
import { CheckIcon, MinusIcon, PlusIcon, ReceiptIcon, UsersIcon } from '../components/Icons'
import { btnSecondary, card, Spinner } from '../components/ui'
import {
  claimantsByUnit,
  eachCents,
  freeUnitCount,
  joinNames,
  lowestFreeUnit,
  ME_LABEL,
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

type Filter = 'all' | 'mine' | 'open'

export function ClaimsTab({ state, split, me, fmt, actions }: Props) {
  const [sheetItemId, setSheetItemId] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const closeSheet = useCallback(() => setSheetItemId(null), [])

  const names = new Map(state.participants.map((p) => [p.id, p.name]))
  const nameOf = (id: string) => names.get(id) ?? 'Alguien'
  const ctx: Ctx = { state, me, fmt, nameOf, shares: unitShares(split), actions }

  const myLines = split.participants.find((p) => p.participantId === me)?.lines ?? []
  const myCentsFor = (itemId: string) => myLines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.cents, 0)

  const items = [...state.items].sort((a, b) => a.position - b.position)
  const sheetItem = items.find((i) => i.id === sheetItemId) ?? null

  if (items.length === 0) {
    return (
      <div className={`${card} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
        <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-sunken text-ink-muted" aria-hidden="true">
          <ReceiptIcon className="h-6 w-6" />
        </span>
        <p className="font-display text-lg font-semibold">Aún no hay nada</p>
        <p className="text-sm text-ink-soft">Toca el lápiz de arriba para añadir lo que hay en la cuenta.</p>
      </div>
    )
  }

  const openIds = new Set(items.filter((i) => freeUnitCount(i, claimantsByUnit(state, i.id)) > 0).map((i) => i.id))
  const mineIds = new Set(state.claims.filter((c) => c.participantId === me).map((c) => c.itemId))
  const visible = items.filter((i) => (filter === 'mine' ? mineIds.has(i.id) : filter === 'open' ? openIds.has(i.id) : true))

  const filters: [Filter, string, number][] = [
    ['all', 'Todo', items.length],
    ['mine', 'Lo mío', items.filter((i) => mineIds.has(i.id)).length],
    ['open', 'Sin asignar', openIds.size],
  ]

  return (
    <>
      <div className="flex flex-col gap-2.5">
        <p className="px-1 text-sm text-ink-soft">
          Toca lo que has tomado. ¿Algo compartido? Usa <strong className="font-semibold text-ink">Compartir</strong>.
        </p>
        {items.length > 4 && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5" role="group" aria-label="Filtrar artículos">
            {filters.map(([value, label, count]) => {
              const on = filter === value
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(value)}
                  className={`press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${on ? 'border-ink bg-ink text-page' : 'border-line-strong bg-paper text-ink-soft hover:border-ink-muted'}`}
                >
                  {value === 'open' && <span className={`h-2 w-2 rounded-full ${count > 0 ? 'bg-due' : 'bg-ok'}`} aria-hidden="true" />}
                  {label}
                  <span className={`money text-xs ${on ? 'text-page/75' : 'text-ink-muted'}`}>{count}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-card border border-dashed border-line-strong px-5 py-8 text-center text-sm text-ink-soft">
          {filter === 'mine' ? 'Aún no has marcado nada. Toca lo tuyo en «Todo» para quedártelo.' : 'Todo tiene a alguien asignado. ¡Genial!'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((item) => (
            <li key={item.id}>
              {item.quantity === 1 ? (
                <SingleItemCard item={item} ctx={ctx} myCents={myCentsFor(item.id)} onOpenSheet={() => setSheetItemId(item.id)} />
              ) : (
                <MultiItemCard item={item} ctx={ctx} myCents={myCentsFor(item.id)} onOpenSheet={() => setSheetItemId(item.id)} />
              )}
            </li>
          ))}
        </ul>
      )}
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
  if (item.quantity === 1) return `${ctx.fmt(item.unitPriceCents)} · marca a quienes lo tomaron`
  const free = freeUnitCount(item, claimantsByUnit(ctx.state, item.id))
  const left = free === 0 ? 'todas asignadas' : `${free === 1 ? 'queda' : 'quedan'} ${free} de ${item.quantity}`
  return `${item.quantity} × ${ctx.fmt(item.unitPriceCents)} · ${left}`
}

const claimKey = (itemId: string, unit: number, pid: string) => `${itemId}:${unit}:${pid}`

/** Short people list for one line of text: "Tú, Ana y Luis", "Tú + 12" or "9 personas" */
function shortNames(names: string[]): string {
  if (names.length <= 3) return joinNames(names)
  return names[0] === ME_LABEL ? `${ME_LABEL} + ${names.length - 1}` : `${names.length} personas`
}

const people = (ids: string[], ctx: Ctx) => ids.map((id) => ({ id, name: ctx.nameOf(id) }))

const cardState = (mine: boolean) =>
  mine ? 'border-primary bg-primary-tint shadow-[0_0_0_1px_var(--color-primary),var(--shadow-card)]' : 'border-line bg-paper shadow-card'

/** "Nobody yet" marker, in the unclaimed colour */
function NobodyYet({ label = 'Nadie aún', dot = true }: { label?: string; dot?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-due-ink">
      {dot && <span className="h-2 w-2 shrink-0 rounded-full border-2 border-due" aria-hidden="true" />}
      {label}
    </span>
  )
}

// ---------- Quantity 1 ----------

function SingleItemCard({ item, ctx, myCents, onOpenSheet }: { item: Item; ctx: Ctx; myCents: number; onOpenSheet: () => void }) {
  const { me, fmt, actions } = ctx
  const claimants = claimantsByUnit(ctx.state, item.id).get(0) ?? []
  const mine = claimants.includes(me)
  const key = claimKey(item.id, 0, me)
  const busy = actions.pending.has(key)
  const each = claimants.length > 0 ? eachCents(item, 0, claimants.length, ctx.shares) : null

  return (
    <div className={`flex items-stretch overflow-hidden rounded-card border transition-[background-color,border-color,box-shadow] duration-200 ${cardState(mine)}`}>
      <button
        type="button"
        onClick={() => actions.setClaim({ itemId: item.id, unit: 0, participantId: me }, !mine, key)}
        disabled={busy}
        aria-pressed={mine}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-3 pr-2 pl-3.5 text-left transition-colors hover:bg-ink/[0.025] focus-visible:bg-primary-tint focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary active:bg-ink/[0.05] disabled:cursor-progress"
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${mine ? 'border-primary bg-primary text-white' : 'border-line-strong bg-paper'}`}
          aria-hidden="true"
        >
          {busy ? <Spinner className={`h-4 w-4 ${mine ? '' : 'text-primary'}`} /> : mine && <CheckIcon className="h-4 w-4 animate-pop" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-3">
            <span className="line-clamp-2 min-w-0 leading-snug font-semibold">{item.name}</span>
            <span className="money shrink-0 font-semibold">{fmt(item.unitPriceCents)}</span>
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-ink-muted">
            {claimants.length === 0 ? (
              <NobodyYet />
            ) : (
              <>
                <AvatarStack people={people(claimants, ctx)} me={me} size="xs" max={3} />
                <span className="money min-w-0 flex-1 truncate">
                  {shortNames(namesFor(claimants, me, ctx.nameOf))}
                  {claimants.length > 1 && !mine && each !== null && ` · ${fmt(each)} por persona`}
                </span>
                {mine && claimants.length > 1 && (
                  <span className="money shrink-0 text-xs font-bold text-primary">Tú {fmt(myCents)}</span>
                )}
              </>
            )}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onOpenSheet}
        aria-label={`Compartir ${item.name} con más gente`}
        className="flex w-15 shrink-0 flex-col items-center justify-center gap-0.5 border-l border-dashed border-line-strong text-[0.6875rem] font-bold text-ink-muted transition-colors hover:bg-primary-tint hover:text-primary focus-visible:bg-primary-tint focus-visible:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary active:bg-primary-soft"
      >
        <UsersIcon className="h-5 w-5" />
        Compartir
      </button>
    </div>
  )
}

function SinglePeopleList({ item, ctx }: { item: Item; ctx: Ctx }) {
  const claimants = claimantsByUnit(ctx.state, item.id).get(0) ?? []
  return <PeopleChecklist item={item} unit={0} claimants={claimants} ctx={ctx} />
}

// ---------- Quantity > 1 ----------

/** One pip per unit: filled = taken (cobalt when it's yours), hollow terracotta = still free */
function UnitPips({ item, byUnit, me }: { item: Item; byUnit: Map<number, string[]>; me: string }) {
  if (item.quantity > 12) return null
  return (
    <span className="flex items-center gap-1" aria-hidden="true">
      {Array.from({ length: item.quantity }, (_, u) => {
        const ids = byUnit.get(u) ?? []
        const cls = ids.length === 0 ? 'border-2 border-due bg-transparent' : ids.includes(me) ? 'bg-primary' : 'bg-ink-muted/55'
        return <span key={u} className={`h-2.5 w-2.5 rounded-full transition-colors ${cls}`} />
      })}
    </span>
  )
}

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
    <div className={`rounded-card border p-3.5 transition-[background-color,border-color,box-shadow] duration-200 ${cardState(myCents > 0)}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="line-clamp-2 leading-snug font-semibold">{item.name}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
            <span className="money text-ink-muted">
              {item.quantity} × {fmt(item.unitPriceCents)}
            </span>
            <UnitPips item={item} byUnit={byUnit} me={me} />
            {free === 0 ? (
              <span className="font-semibold text-ink-muted">Todo asignado</span>
            ) : (
              <NobodyYet label={free === 1 ? 'Queda 1' : `Quedan ${free}`} dot={item.quantity > 12} />
            )}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="money font-semibold">{fmt(item.quantity * item.unitPriceCents)}</p>
          {myCents > 0 && <p className="money text-xs font-bold text-primary">Tú {fmt(myCents)}</p>}
        </div>
      </div>

      {groups.size > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-1.5 text-sm text-ink-soft">
          {[...groups.values()].map((g) => (
            <li
              key={g.ids.join('|')}
              className={`flex max-w-full min-w-0 items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-0.5 ${g.ids.includes(me) ? 'bg-primary-soft' : 'bg-sunken/80'}`}
            >
              <AvatarStack people={people(g.ids, ctx)} me={me} size="xs" max={3} />
              <span className="money min-w-0 truncate">
                <span className={g.ids.includes(me) ? 'font-semibold text-ink' : ''}>{shortNames(namesFor(g.ids, me, ctx.nameOf))}</span>
                {g.units.length > 1 && <span className="font-semibold"> ×{g.units.length}</span>}
                {g.ids.length > 1 && <span className="text-ink-muted"> · {fmt(eachCents(item, g.units[0], g.ids.length, ctx.shares))} por persona</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex items-center gap-2">
        <div className="flex flex-1 items-center gap-2">
          <div
            className="flex items-center overflow-hidden rounded-control border border-line-strong bg-paper"
            role="group"
            aria-label={`Cuántas unidades de ${item.name} son solo tuyas`}
          >
            <button
              type="button"
              onClick={() => {
                const unit = mySoloUnits[mySoloUnits.length - 1]
                if (unit !== undefined) actions.setClaim({ itemId: item.id, unit, participantId: me }, false, minusKey)
              }}
              disabled={soloCount === 0 || busyMinus || busyPlus}
              className="press inline-flex h-11 w-11 items-center justify-center text-ink-soft hover:bg-sunken disabled:opacity-30 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              aria-label="Una menos para mí"
            >
              {busyMinus ? <Spinner className="h-4 w-4" /> : <MinusIcon />}
            </button>
            <span
              key={soloCount}
              className={`money w-7 text-center text-lg font-bold ${soloCount > 0 ? 'animate-pop text-primary' : 'text-ink-muted'}`}
              aria-live="polite"
            >
              {soloCount}
            </span>
            <button
              type="button"
              onClick={() => {
                if (freeUnit !== null) actions.setClaim({ itemId: item.id, unit: freeUnit, participantId: me }, true, plusKey)
              }}
              disabled={freeUnit === null || busyPlus || busyMinus}
              className={`press inline-flex h-11 w-11 items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:opacity-30 ${freeUnit !== null ? 'bg-primary text-white hover:bg-primary-strong' : 'text-ink-soft'}`}
              aria-label="Una más para mí"
            >
              {busyPlus ? <Spinner className="h-4 w-4" /> : <PlusIcon />}
            </button>
          </div>
          <span className="text-sm leading-tight text-ink-muted">solo yo</span>
        </div>
        <button type="button" onClick={onOpenSheet} className={`${btnSecondary} min-h-11 px-3.5 text-sm text-ink-soft shadow-none`}>
          <UsersIcon className="h-4 w-4" /> Compartir
        </button>
      </div>
      {free === 0 && <p className="mt-2 text-xs text-ink-muted">No quedan unidades libres. Usa «Compartir» para unirte a alguien.</p>}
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
    <div className="flex flex-col gap-2.5">
      {units.length === 0 && (
        <p className="rounded-control bg-due-soft px-3.5 py-3 text-sm font-medium text-due-ink">Aún no lo ha marcado nadie. Empieza a compartir una unidad abajo.</p>
      )}
      {units.map((unit, idx) => {
        const ids = byUnit.get(unit) ?? []
        const mine = ids.includes(me)
        const key = claimKey(item.id, unit, me)
        const busy = actions.pending.has(key)
        const each = eachCents(item, unit, ids.length, ctx.shares)
        const isOpen = expanded === unit
        return (
          <div key={unit} className={`rounded-card border p-3 transition-colors ${mine ? 'border-primary bg-primary-tint' : 'border-line bg-paper'}`}>
            <div className="flex items-center gap-3">
              <AvatarStack people={people(ids, ctx)} me={me} size="md" max={3} />
              <div className="min-w-0 flex-1">
                <p className="leading-snug font-semibold">{joinNames(namesFor(ids, me, ctx.nameOf))}</p>
                <p className="money text-sm text-ink-muted">{ids.length > 1 ? `${fmt(each)} por persona` : `${fmt(each)} · sin compartir`}</p>
              </div>
              <button
                type="button"
                onClick={() => actions.setClaim({ itemId: item.id, unit, participantId: me }, !mine, key)}
                disabled={busy}
                className={`press inline-flex min-h-11 min-w-20 items-center justify-center gap-1 rounded-control px-3 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 ${mine ? 'border border-line-strong bg-paper text-ink-soft' : 'bg-primary-soft text-primary-strong hover:bg-primary hover:text-white'}`}
              >
                {busy && <Spinner className="h-4 w-4" />}
                {mine ? 'Salir' : 'Unirme'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(isOpen ? null : unit)}
              aria-expanded={isOpen}
              className="mt-1 -mb-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >
              {isOpen ? 'Ocultar personas' : `Añadir o quitar personas (${ids.length})`}
            </button>
            {isOpen && (
              <div className="mt-1 animate-rise border-t border-dashed border-line-strong pt-1">
                <PeopleChecklist item={item} unit={unit} claimants={ids} ctx={ctx} labelPrefix={`Unidad ${idx + 1}`} />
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
        className="press mt-1 flex min-h-12 w-full items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong font-semibold text-primary hover:border-primary hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
      >
        {actions.pending.has(newKey) ? <Spinner /> : <PlusIcon />} Compartir una unidad
      </button>
      {freeUnit === null && <p className="text-center text-sm text-ink-muted">Las {item.quantity} unidades están asignadas: únete a una de arriba.</p>}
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
  const sorted = [...ctx.state.participants].sort((a, b) =>
    a.id === me ? -1 : b.id === me ? 1 : a.name.localeCompare(b.name),
  )
  return (
    <ul className="flex flex-col gap-1" aria-label={labelPrefix ? `${labelPrefix}: personas` : 'Personas'}>
      {sorted.map((p) => {
        const checked = claimants.includes(p.id)
        const key = claimKey(item.id, unit, p.id)
        const busy = actions.pending.has(key)
        return (
          <li key={p.id}>
            <label
              className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-control px-2 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-primary ${checked ? 'bg-primary-tint' : 'hover:bg-sunken/60'}`}
            >
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-primary focus-visible:outline-none"
                checked={checked}
                disabled={busy}
                onChange={() => actions.setClaim({ itemId: item.id, unit, participantId: p.id }, !checked, key)}
              />
              <Avatar name={p.name} isMe={p.id === me} size="md" />
              <span className={`min-w-0 flex-1 truncate ${checked ? 'font-semibold' : ''}`}>
                {p.name}
                {p.id === me && <span className="ml-1.5 text-sm font-semibold text-primary">(tú)</span>}
              </span>
              {busy && <Spinner className="h-4 w-4 text-ink-muted" />}
            </label>
          </li>
        )
      })}
    </ul>
  )
}
