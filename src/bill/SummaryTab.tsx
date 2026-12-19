import { useState } from 'react'
import type { ItemStatus, ParticipantSplit, SplitLine, SplitResult } from '../../shared/types'
import { Avatar } from '../components/Avatar'
import { AlertIcon, CheckIcon, ChevronDownIcon, RefreshIcon } from '../components/Icons'
import { Spinner } from '../components/ui'
import { formatFrac, frac, sub, whole } from '../fraction'
import { joinNames, namesFor } from './model'

interface Props {
  split: SplitResult
  me: string
  extraCents: number
  fmt: (cents: number) => string
  nameOf: (participantId: string) => string
  refreshing: boolean
  updatedAt: number
  onRefresh: () => void
  /** I have portions in "Lo mío" that are not saved yet */
  unsaved: boolean
  onGoToMine: () => void
}

export function SummaryTab({ split, me, extraCents, fmt, nameOf, refreshing, updatedAt, onRefresh, unsaved, onGoToMine }: Props) {
  const people = [...split.participants].sort((a, b) =>
    a.participantId === me ? -1 : b.participantId === me ? 1 : a.name.localeCompare(b.name),
  )
  const under = split.items.filter((i) => i.state === 'under')
  const over = split.items.filter((i) => i.state === 'over')
  const covered = split.items.length > 0 && under.length === 0 && over.length === 0
  const underItemsCents = under.reduce((s, i) => s + i.remainingCents, 0)
  // With no over-assigned line, what is left includes those lines' share of the extras,
  // so it matches the header's "por asignar".
  const underCents = over.length === 0 ? split.remainingCents : underItemsCents
  const overCents = over.reduce((s, i) => s - i.remainingCents, 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="-mt-1 flex items-center justify-between gap-2 pl-1 text-xs text-ink-muted">
        <span aria-live="polite">{updatedAt > 0 ? `Actualizado a las ${timeOf(updatedAt)}` : ''}</span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="press inline-flex min-h-11 items-center gap-1.5 rounded-control px-3 text-sm font-semibold text-primary hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
        >
          {refreshing ? <Spinner className="h-4 w-4" /> : <RefreshIcon className="h-4 w-4" />} Actualizar
        </button>
      </div>

      {unsaved && (
        <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-card border border-dashed border-primary/50 bg-primary-tint px-4 py-2 text-sm text-ink-soft">
          <span>Tienes cambios sin guardar en «Lo mío». Aquí aún no cuentan.</span>
          <button
            type="button"
            onClick={onGoToMine}
            className="press -mr-2 min-h-11 rounded-control px-2 font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
          >
            Ir a guardar
          </button>
        </p>
      )}

      {split.items.length === 0 ? null : covered ? (
        <div className="flex animate-rise items-center gap-3 rounded-card border border-ok-line bg-ok-soft p-4 text-ok-ink" role="status">
          <span className="flex h-10 w-10 shrink-0 animate-pop items-center justify-center rounded-full bg-ok text-white shadow-card">
            <CheckIcon className="h-6 w-6" />
          </span>
          <div>
            <p className="font-display text-lg leading-tight font-semibold">Todo cubierto</p>
            <p className="text-sm">Cada artículo está repartido justo.</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2" role="status">
          {over.length > 0 && (
            <div className="flex items-center gap-3 rounded-card border border-danger/30 bg-danger-soft p-4 text-danger">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger text-white" aria-hidden="true">
                <AlertIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Se ha asignado de más</p>
                <p className="text-sm">
                  {over.length === 1 ? 'Un artículo suma' : `${over.length} artículos suman`} más de lo que hay en la cuenta.
                </p>
              </div>
              <span className="money shrink-0 font-display text-2xl leading-none font-semibold">+{fmt(overCents)}</span>
            </div>
          )}
          {under.length > 0 && (
            <div className="flex items-center gap-3 rounded-card border border-due-line bg-due-soft p-4 text-due-ink">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-due text-white" aria-hidden="true">
                <AlertIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Falta por cubrir</p>
                <p className="text-sm">
                  {under.length === 1 ? 'Hay un artículo sin repartir del todo.' : `Hay ${under.length} artículos sin repartir del todo.`}
                </p>
              </div>
              <span className="money shrink-0 font-display text-2xl leading-none font-semibold">{fmt(underCents)}</span>
            </div>
          )}
        </div>
      )}

      {over.length > 0 && <OverAssigned lines={over} me={me} nameOf={nameOf} fmt={fmt} />}

      <section aria-labelledby="per-person" className="drop-shadow-[0_1px_1.5px_rgb(42_33_27/0.16)]">
        <div className="edge-bottom bg-paper">
          <div className="px-4 pt-5 pb-5">
            <h2 id="per-person" className="text-center text-xs font-bold tracking-[0.14em] text-ink-muted uppercase">
              Quién paga qué
            </h2>
            <div className="rule-dashed mt-4" aria-hidden="true" />
            {people.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-soft">Aún no se ha unido nadie. Comparte el enlace para que cada uno marque lo suyo.</p>
            ) : (
              <ul>
                {people.map((p) => (
                  <PersonRow key={p.participantId} person={p} isMe={p.participantId === me} hasExtras={extraCents !== 0} fmt={fmt} />
                ))}
              </ul>
            )}

            <div className="money flex flex-col gap-0.5 border-t border-dashed border-line-strong pt-3 text-sm text-ink-soft">
              <div className="flex items-baseline justify-between">
                <span>Artículos</span>
                <span>{fmt(split.itemsTotalCents)}</span>
              </div>
              {extraCents !== 0 && (
                <div className="flex items-baseline justify-between">
                  <span>{extraCents < 0 ? 'Descuento' : 'Extras'}</span>
                  <span>{fmt(extraCents)}</span>
                </div>
              )}
            </div>
            <div className="mt-3 h-[3px] border-y border-ink" aria-hidden="true" />
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-sm font-bold tracking-[0.08em] uppercase">Total de la cuenta</span>
              <span className="money font-display text-[1.75rem] leading-none font-semibold">{fmt(split.billTotalCents)}</span>
            </div>
          </div>
        </div>
      </section>

      {under.length > 0 && <Unclaimed lines={under} extrasCents={underCents - underItemsCents} remainingCents={underCents} fmt={fmt} />}
    </div>
  )
}

function timeOf(ms: number): string {
  return new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
}

/** "⅓ de Nachos", "2 × Cerveza", "Tarta", "1 ⅓ de Nachos" */
function lineLabel(line: Pick<SplitLine, 'numerator' | 'denominator' | 'itemName'>): string {
  const p = frac(line.numerator, line.denominator)
  if (p.d === 1) return p.n === 1 ? line.itemName : `${p.n} × ${line.itemName}`
  return `${formatFrac(p)} de ${line.itemName}`
}

function PersonRow({ person, isMe, hasExtras, fmt }: { person: ParticipantSplit; isMe: boolean; hasExtras: boolean; fmt: (c: number) => string }) {
  const [open, setOpen] = useState(false)
  const panelId = `person-${person.participantId}`
  return (
    <li className="border-b border-dashed border-line-strong last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className="-mx-2 flex min-h-14 w-[calc(100%+1rem)] items-center gap-3 rounded-control px-2 py-2.5 text-left transition-colors hover:bg-sunken/50 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Avatar name={person.name} isMe={isMe} size="md" />
        <span className="min-w-0 flex-1 truncate font-semibold">
          {person.name}
          {isMe && <span className="ml-1.5 rounded-full bg-primary px-2 py-0.5 align-[0.1em] text-[0.6875rem] font-bold text-white">tú</span>}
        </span>
        <span className={`money font-semibold ${person.totalCents === 0 ? 'text-ink-muted' : isMe ? 'text-primary' : ''}`}>{fmt(person.totalCents)}</span>
        <ChevronDownIcon className={`h-5 w-5 shrink-0 text-ink-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={panelId} className="mb-3 ml-11 animate-rise text-sm">
          {person.lines.length === 0 ? (
            <p className="py-1 text-ink-muted">Nada marcado todavía.</p>
          ) : (
            <ul>
              {person.lines.map((l) => (
                <li key={l.itemId} className="flex items-baseline justify-between gap-3 py-0.5">
                  <span className="money min-w-0 text-ink-soft">{lineLabel(l)}</span>
                  <span className="money shrink-0">{fmt(l.cents)}</span>
                </li>
              ))}
            </ul>
          )}
          {(hasExtras || person.extraCents !== 0) && (
            <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-dotted border-line-strong pt-1 text-ink-muted">
              <span>{person.extraCents < 0 ? 'Parte del descuento' : 'Parte de los extras'}</span>
              <span className="money">{fmt(person.extraCents)}</span>
            </div>
          )}
        </div>
      )}
    </li>
  )
}

const claimedOf = (s: ItemStatus) => frac(s.claimedNumerator, s.claimedDenominator)

function OverAssigned({ lines, me, nameOf, fmt }: { lines: ItemStatus[]; me: string; nameOf: (id: string) => string; fmt: (c: number) => string }) {
  return (
    <section aria-labelledby="over" className="rounded-card border-2 border-danger/40 bg-paper p-4">
      <h2 id="over" className="flex items-center gap-2 font-semibold text-danger">
        <span className="h-2.5 w-2.5 rounded-full bg-danger" aria-hidden="true" />
        Se ha asignado de más
      </h2>
      <p className="mt-1 text-sm text-ink-soft">Alguien ha contado de más y los totales superan la cuenta. Revisadlo entre vosotros.</p>
      <ul className="mt-2 flex flex-col gap-2 text-sm">
        {lines.map((s) => (
          <li key={s.itemId} className="border-t border-dashed border-line-strong pt-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="money min-w-0 font-semibold text-ink">
                {s.itemName}: {formatFrac(sub(claimedOf(s), whole(s.quantity)))} de más
              </span>
              <span className="money shrink-0 font-semibold text-danger">+{fmt(-s.remainingCents)}</span>
            </div>
            <p className="money text-ink-muted">
              Hay {s.quantity}, marcado {formatFrac(claimedOf(s))} · {joinNames(namesFor(s.participantIds, me, nameOf))}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Unclaimed({ lines, extrasCents, remainingCents, fmt }: { lines: ItemStatus[]; extrasCents: number; remainingCents: number; fmt: (c: number) => string }) {
  return (
    <section aria-labelledby="unclaimed" className="rounded-card border-2 border-dashed border-due-line bg-paper p-4">
      <h2 id="unclaimed" className="flex items-center gap-2 font-semibold text-due-ink">
        <span className="h-2.5 w-2.5 rounded-full border-2 border-due" aria-hidden="true" />
        Sin asignar
      </h2>
      <ul className="mt-2 text-sm">
        {lines.map((s) => (
          <li key={s.itemId} className="flex items-baseline justify-between gap-3 py-0.5">
            <span className="money min-w-0 text-ink-soft">
              {s.itemName}: falta {formatFrac(sub(whole(s.quantity), claimedOf(s)))}
            </span>
            <span className="money shrink-0">{fmt(s.remainingCents)}</span>
          </li>
        ))}
        {extrasCents !== 0 && (
          <li className="flex items-baseline justify-between gap-3 py-0.5">
            <span className="min-w-0 text-ink-soft">Su parte de extras</span>
            <span className="money shrink-0">{fmt(extrasCents)}</span>
          </li>
        )}
      </ul>
      <div className="money mt-2 flex items-baseline justify-between border-t border-dashed border-due-line pt-2 font-semibold text-due-ink">
        <span>Falta por cubrir</span>
        <span>{fmt(remainingCents)}</span>
      </div>
    </section>
  )
}
