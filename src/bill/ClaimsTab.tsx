import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import type { BillState, Item, ItemStatus, SplitResult } from '../../shared/types'
import { MAX_DENOMINATOR } from '../../shared/types'
import { AvatarStack } from '../components/Avatar'
import { CheckIcon, ChevronDownIcon, CloseIcon, MinusIcon, PlusIcon, ReceiptIcon } from '../components/Icons'
import { card } from '../components/ui'
import type { Frac } from '../fraction'
import { add, cmp, eq, formatFrac, frac, fracPart, isZero, sub, whole, wholePart, ZERO } from '../fraction'
import type { Portions } from './model'
import { joinNames, othersOn, suggestedDenominator } from './model'

interface Props {
  /** Bill as saved on the server */
  state: BillState
  /** Split of the bill with my saved claims replaced by my draft */
  split: SplitResult
  me: string
  /** My draft */
  portions: Portions
  setPortion: (itemId: string, value: Frac) => void
  fmt: (cents: number) => string
}

type Filter = 'all' | 'mine' | 'open' | 'over'

const QUICK_SHARES = [2, 3, 4, 5, 6]

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

export function ClaimsTab({ state, split, me, portions, setPortion, fmt }: Props) {
  const [filter, setFilter] = useState<Filter>('all')

  const items = [...state.items].sort((a, b) => a.position - b.position)
  const statusById = new Map(split.items.map((s) => [s.itemId, s]))
  const myLines = split.participants.find((p) => p.participantId === me)?.lines ?? []
  const myCentsFor = (itemId: string) => myLines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.cents, 0)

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

  const stateOf = (id: string) => statusById.get(id)?.state ?? 'under'
  const mineIds = new Set(Object.keys(portions))
  const openCount = items.filter((i) => stateOf(i.id) === 'under').length
  const overCount = items.filter((i) => stateOf(i.id) === 'over').length
  // A filter whose lines all went away falls back to "all"
  const active: Filter = filter === 'over' && overCount === 0 ? 'all' : filter
  const visible = items.filter((i) =>
    active === 'mine' ? mineIds.has(i.id) : active === 'open' ? stateOf(i.id) === 'under' : active === 'over' ? stateOf(i.id) === 'over' : true,
  )

  const filters: [Filter, string, number][] = [
    ['all', 'Todo', items.length],
    ['mine', 'Lo mío', items.filter((i) => mineIds.has(i.id)).length],
    ['open', 'Sin asignar', openCount],
  ]
  if (overCount > 0) filters.push(['over', 'De más', overCount])

  return (
    <>
      <div className="flex flex-col gap-2.5">
        <p className="px-1 text-sm text-ink-soft">
          Marca solo lo tuyo. Si compartiste un plato, di <strong className="font-semibold text-ink">entre cuántos</strong>.
        </p>
        {items.length > 4 && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5" role="group" aria-label="Filtrar artículos">
            {filters.map(([value, label, count]) => {
              const on = active === value
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(value)}
                  className={`press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold ${focusRing} ${on ? 'border-ink bg-ink text-page' : 'border-line-strong bg-paper text-ink-soft hover:border-ink-muted'}`}
                >
                  {value === 'open' && <span className={`h-2 w-2 rounded-full ${count > 0 ? 'bg-due' : 'bg-ok'}`} aria-hidden="true" />}
                  {value === 'over' && <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />}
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
          {active === 'mine' ? 'Aún no has marcado nada. Vuelve a «Todo» y marca lo tuyo.' : 'Todo tiene a alguien asignado. ¡Genial!'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {visible.map((item) => (
            <li key={item.id}>
              <ItemCard
                item={item}
                status={statusById.get(item.id)}
                mine={portions[item.id] ?? ZERO}
                myCents={myCentsFor(item.id)}
                others={othersOn(state, item.id, me)}
                me={me}
                fmt={fmt}
                onChange={(value) => setPortion(item.id, value)}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

// ---------- One bill line ----------

interface Other {
  id: string
  name: string
  portion: Frac
}

interface CardProps {
  item: Item
  status: ItemStatus | undefined
  mine: Frac
  myCents: number
  others: Other[]
  me: string
  fmt: (cents: number) => string
  onChange: (value: Frac) => void
}

function ItemCard({ item, status, mine, myCents, others, me, fmt, onChange }: CardProps) {
  const uid = useId()
  const qty = item.quantity
  const max = whole(qty)
  const w = wholePart(mine)
  const f = fracPart(mine)
  const hasMine = !isZero(mine)
  const suggested = suggestedDenominator(others)

  const [shareOpen, setShareOpen] = useState(() => !isZero(f))
  const [moreOpen, setMoreOpen] = useState(() => f.n === 1 && f.d > QUICK_SHARES[QUICK_SHARES.length - 1])
  const [customOpen, setCustomOpen] = useState(() => f.n > 1)

  /** Keep the whole units, replace the part of a unit; never above the quantity */
  function setFraction(part: Frac) {
    const units = isZero(part) ? w : Math.min(w, qty - 1)
    onChange(add(whole(units), part))
  }
  function setWhole(units: number) {
    const u = Math.max(0, Math.min(qty, units))
    onChange(u >= qty ? max : add(whole(u), f))
  }
  function share(n: number) {
    setFraction(eq(f, frac(1, n)) ? ZERO : frac(1, n))
    setShareOpen(true)
    setMoreOpen(false)
    setCustomOpen(false)
  }

  const isShare = (n: number) => f.n === 1 && f.d === n
  // Only a nudge while I have nothing on this line
  const sharedWithOthers = suggested !== null && !hasMine
  const quickSuggestion = !shareOpen && sharedWithOthers ? suggested : null
  const otherNamesOnSuggestion = suggested ? others.filter((o) => o.portion.d === suggested).map((o) => o.name) : []

  return (
    <article
      aria-labelledby={`${uid}-name`}
      className={`rounded-card border p-3.5 transition-[background-color,border-color,box-shadow] duration-200 ${hasMine ? 'border-primary bg-primary-tint shadow-[0_0_0_1px_var(--color-primary),var(--shadow-card)]' : 'border-line bg-paper shadow-card'}`}
    >
      {/* What the line is */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${uid}-name`} className="line-clamp-2 leading-snug font-semibold">
            {item.name}
          </h3>
          {qty > 1 && (
            <p className="money mt-0.5 text-sm text-ink-muted">
              {qty} × {fmt(item.unitPriceCents)}
            </p>
          )}
        </div>
        <p className="money shrink-0 font-semibold">{fmt(qty * item.unitPriceCents)}</p>
      </div>

      {/* Where the line stands: everyone's saved portions + my draft */}
      <div className="mt-1.5 flex flex-col gap-1 text-sm">
        <LineStatus status={status} qty={qty} />
        {others.length > 0 && (
          <p className="flex min-w-0 items-center gap-1.5 text-ink-soft">
            <AvatarStack people={others} me={me} size="xs" max={3} />
            <span className="money min-w-0 truncate">{othersText(others)}</span>
          </p>
        )}
      </div>

      <div className="rule-dashed mt-3 mb-2.5" aria-hidden="true" />

      {/* My portion */}
      <fieldset>
        <legend className="sr-only">Tu parte de {item.name}</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {qty === 1 ? (
            <button
              type="button"
              aria-pressed={eq(mine, max)}
              onClick={() => onChange(eq(mine, max) ? ZERO : max)}
              className={`press inline-flex min-h-11 items-center gap-2 rounded-control border pr-3.5 pl-2.5 font-semibold ${focusRing} ${eq(mine, max) ? 'border-primary bg-primary text-white' : 'border-line-strong bg-paper text-ink hover:border-primary'}`}
            >
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${eq(mine, max) ? 'border-white bg-white text-primary' : 'border-line-strong'}`}
                aria-hidden="true"
              >
                {eq(mine, max) && <CheckIcon className="h-4 w-4 animate-pop" />}
              </span>
              Lo tomé entero
            </button>
          ) : (
            <Stepper
              label={`Unidades enteras de ${item.name}`}
              value={w}
              min={0}
              max={qty}
              onChange={setWhole}
              suffix={<span className="text-xs leading-tight text-ink-muted">enteras</span>}
              accent
            />
          )}

          {quickSuggestion !== null && (
            <button
              type="button"
              onClick={() => share(quickSuggestion)}
              className={`press inline-flex min-h-11 items-center rounded-control border border-primary/40 bg-primary-soft px-3.5 font-semibold text-primary-strong hover:border-primary ${focusRing}`}
            >
              Entre {quickSuggestion}
            </button>
          )}

          <button
            type="button"
            aria-expanded={shareOpen}
            aria-controls={`${uid}-share`}
            onClick={() => setShareOpen((o) => !o)}
            className={`press -mr-1.5 ml-auto inline-flex min-h-11 items-center gap-1 rounded-control px-2 font-semibold ${focusRing} ${!isZero(f) ? 'text-primary-strong' : 'text-primary'} hover:bg-primary-tint`}
          >
            Compartido
            <ChevronDownIcon className={`h-4 w-4 transition-transform duration-200 ${shareOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {shareOpen && (
          <div id={`${uid}-share`} className="mt-2 animate-rise">
            <p className="mb-1.5 text-sm font-semibold text-ink-soft" id={`${uid}-between`}>
              Compartido entre:
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={`${uid}-between`}>
              {QUICK_SHARES.map((n) => (
                <Chip key={n} on={isShare(n)} hint={n === suggested && sharedWithOthers} onClick={() => share(n)} label={`Entre ${n}`}>
                  {n}
                </Chip>
              ))}
              <Chip
                on={moreOpen || (f.n === 1 && f.d > 6)}
                onClick={() => {
                  setCustomOpen(false)
                  if (moreOpen) return setMoreOpen(false)
                  setMoreOpen(true)
                  // Opening it is already a choice: start at the next number after the quick ones
                  if (!(f.n === 1 && f.d > 6)) setFraction(frac(1, 7))
                }}
                label="Entre más personas"
                expanded={moreOpen}
              >
                …
              </Chip>
            </div>
            {otherNamesOnSuggestion.length > 0 && sharedWithOthers && (
              <p className="mt-1.5 text-xs text-ink-muted">
                {joinNames(otherNamesOnSuggestion)} {otherNamesOnSuggestion.length === 1 ? 'lo ha puesto' : 'lo han puesto'} entre {suggested}.
              </p>
            )}

            {moreOpen && (
              <div className="mt-2 flex animate-rise items-center gap-2 text-sm">
                <span className="font-semibold text-ink-soft">Entre</span>
                <Stepper
                  label="Entre cuántas personas"
                  value={f.n === 1 && f.d > 6 ? f.d : 7}
                  min={2}
                  max={MAX_DENOMINATOR}
                  editable
                  onChange={(n) => setFraction(frac(1, n))}
                />
                <span className="font-semibold text-ink-soft">personas</span>
              </div>
            )}

            <button
              type="button"
              aria-expanded={customOpen}
              onClick={() => {
                setCustomOpen((o) => !o)
                setMoreOpen(false)
              }}
              className={`mt-1 -ml-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-primary hover:underline ${focusRing}`}
            >
              Otra cantidad
              <span className="font-normal text-ink-muted">(⅔, 2/5…)</span>
            </button>
            {customOpen && <CustomPortion f={f} onChange={setFraction} />}
          </div>
        )}
      </fieldset>

      {hasMine && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-control bg-primary-soft/70 py-0.5 pr-0.5 pl-3">
          <p className="money min-w-0 text-sm">
            <span className="text-ink-soft">Tu parte: </span>
            <strong className="font-semibold text-ink">{portionText(mine)}</strong>
            <span className="text-ink-soft"> · </span>
            <strong className="font-semibold text-primary-strong">{fmt(myCents)}</strong>
          </p>
          <button
            type="button"
            onClick={() => {
              onChange(ZERO)
              setMoreOpen(false)
              setCustomOpen(false)
            }}
            className={`press inline-flex min-h-11 shrink-0 items-center gap-1 rounded-control px-3 text-sm font-semibold text-ink-soft hover:bg-paper hover:text-ink ${focusRing}`}
            aria-label={`Quitar tu parte de ${item.name}`}
          >
            <CloseIcon className="h-4 w-4" /> Quitar
          </button>
        </div>
      )}
    </article>
  )
}

/** "1 ⅓", "2", "¼" for my own line; "2 uds." would be noise */
function portionText(p: Frac): string {
  return formatFrac(p)
}

/** "Ana ¼ · Luis ¼", or "Ana ¼, Luis ¼ y 3 más" */
function othersText(others: Other[]): string {
  const parts = others.map((o) => `${o.name} ${formatFrac(o.portion)}`)
  if (parts.length <= 3) return parts.join(' · ')
  return `${parts.slice(0, 2).join(', ')} y ${parts.length - 2} más`
}

function LineStatus({ status, qty }: { status: ItemStatus | undefined; qty: number }) {
  if (!status) return null
  const claimed = frac(status.claimedNumerator, status.claimedDenominator)
  const total = whole(qty)
  if (isZero(claimed)) {
    return (
      <span className="inline-flex items-center gap-1.5 font-semibold text-due-ink">
        <span className="h-2 w-2 shrink-0 rounded-full border-2 border-due" aria-hidden="true" />
        Nadie aún
      </span>
    )
  }
  if (status.state === 'exact' || cmp(claimed, total) === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 font-semibold text-ok-ink">
        <CheckIcon className="h-4 w-4" /> Completo
      </span>
    )
  }
  if (status.state === 'over') {
    return (
      <span className="money inline-flex items-center gap-1.5 font-semibold text-danger">
        <span className="h-2 w-2 shrink-0 rounded-full bg-danger" aria-hidden="true" />
        Se ha asignado de más ({formatFrac(claimed)} de {qty})
      </span>
    )
  }
  const left = formatFrac(sub(total, claimed))
  return (
    <span className="money inline-flex flex-wrap items-center gap-x-1.5 text-ink-soft">
      <span className="h-2 w-2 shrink-0 rounded-full border-2 border-due" aria-hidden="true" />
      {qty > 1 && (
        <span>
          Asignado {formatFrac(claimed)} de {qty} ·
        </span>
      )}
      <span className="font-semibold text-due-ink">Falta {left}</span>
    </span>
  )
}

// ---------- Controls ----------

function Chip({
  on,
  hint = false,
  onClick,
  label,
  expanded,
  children,
}: {
  on: boolean
  hint?: boolean
  onClick: () => void
  label: string
  expanded?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={expanded === undefined ? on : undefined}
      aria-expanded={expanded}
      aria-label={label}
      onClick={onClick}
      className={`press money inline-flex h-11 min-w-11 items-center justify-center rounded-full border px-3 text-base font-semibold ${focusRing} ${
        on
          ? 'border-primary bg-primary text-white'
          : hint
            ? 'border-primary bg-primary-soft text-primary-strong ring-2 ring-primary/25'
            : 'border-line-strong bg-paper text-ink hover:border-primary'
      }`}
    >
      {children}
    </button>
  )
}

/** [−] value [+]; with `editable` the number can also be typed */
function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  editable = false,
  accent = false,
  suffix,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  editable?: boolean
  accent?: boolean
  suffix?: ReactNode
}) {
  const [text, setText] = useState<string | null>(null)
  const set = (v: number) => {
    setText(null)
    onChange(Math.max(min, Math.min(max, v)))
  }
  const btn = `press inline-flex h-11 w-11 items-center justify-center disabled:opacity-30 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary`
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center overflow-hidden rounded-control border border-line-strong bg-paper" role="group" aria-label={label}>
        <button type="button" onClick={() => set(value - 1)} disabled={value <= min} className={`${btn} text-ink-soft hover:bg-sunken`} aria-label={`${label}: uno menos`}>
          <MinusIcon />
        </button>
        {editable ? (
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label={label}
            value={text ?? String(value)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const t = e.target.value.replace(/\D/g, '').slice(0, 2)
              setText(t)
              const n = Number(t)
              if (t !== '' && n >= min && n <= max) onChange(n)
            }}
            onBlur={() => setText(null)}
            className="money h-11 w-10 bg-transparent text-center text-lg font-bold text-primary outline-none focus:bg-primary-tint"
          />
        ) : (
          <span key={value} className={`money w-7 text-center text-lg font-bold ${value > 0 ? 'animate-pop text-primary' : 'text-ink-muted'}`}>
            {value}
          </span>
        )}
        <button
          type="button"
          onClick={() => set(value + 1)}
          disabled={value >= max}
          className={`${btn} ${accent && value < max ? 'bg-primary text-white hover:bg-primary-strong' : 'text-ink-soft hover:bg-sunken'}`}
          aria-label={`${label}: uno más`}
        >
          <PlusIcon />
        </button>
      </div>
      {suffix}
    </div>
  )
}

/** "Tus partes [2] de [5]": any fraction of one unit */
function CustomPortion({ f, onChange }: { f: Frac; onChange: (part: Frac) => void }) {
  // Remember the parts as typed (2/4 stays 2 of 4 while editing, even though it is ½)
  const [parts, setParts] = useState(() => (f.n > 0 ? { n: f.n, d: f.d } : { n: 2, d: 3 }))
  // Opening the panel changes nothing; once "Usar" is tapped, the steppers apply live
  const [live, setLive] = useState(() => f.n > 0)
  const shown = frac(parts.n, parts.d)
  const update = (n: number, d: number) => {
    const nn = Math.max(1, Math.min(d - 1, n))
    setParts({ n: nn, d })
    if (live) onChange(frac(nn, d))
  }
  return (
    <div className="mt-1 flex animate-rise flex-col gap-2 rounded-control bg-sunken/70 p-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <Stepper label="Tus partes" value={parts.n} min={1} max={parts.d - 1} onChange={(n) => update(n, parts.d)} />
        <span className="font-semibold text-ink-soft">de</span>
        <Stepper label="Partes en total" value={parts.d} min={2} max={MAX_DENOMINATOR} onChange={(d) => update(parts.n, d)} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-ink-soft">
          {parts.n} de {parts.d} partes iguales = <strong className="money font-semibold text-ink">{formatFrac(shown)}</strong>
        </span>
        {!eq(f, shown) && (
          <button
            type="button"
            onClick={() => {
              setLive(true)
              onChange(shown)
            }}
            className={`press inline-flex min-h-11 shrink-0 items-center rounded-control bg-primary px-4 font-semibold text-white hover:bg-primary-strong ${focusRing}`}
          >
            Usar {formatFrac(shown)}
          </button>
        )}
      </div>
    </div>
  )
}
