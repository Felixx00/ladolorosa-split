import { useState } from 'react'
import type { ParticipantSplit, SplitLine, SplitResult, UnclaimedUnit } from '../../shared/types'
import { Avatar } from '../components/Avatar'
import { AlertIcon, CheckIcon, ChevronDownIcon } from '../components/Icons'

interface Props {
  split: SplitResult
  me: string
  extraCents: number
  fmt: (cents: number) => string
}

export function SummaryTab({ split, me, extraCents, fmt }: Props) {
  const people = [...split.participants].sort((a, b) =>
    a.participantId === me ? -1 : b.participantId === me ? 1 : a.name.localeCompare(b.name),
  )
  const covered = split.unclaimed.length === 0 && split.remainingCents === 0

  return (
    <div className="flex flex-col gap-4">
      {covered ? (
        <div className="flex animate-rise items-center gap-3 rounded-card border border-ok-line bg-ok-soft p-4 text-ok-ink" role="status">
          <span className="flex h-10 w-10 shrink-0 animate-pop items-center justify-center rounded-full bg-ok text-white shadow-card">
            <CheckIcon className="h-6 w-6" />
          </span>
          <div>
            <p className="font-display text-lg leading-tight font-semibold">Todo cubierto</p>
            <p className="text-sm">Cada artículo tiene a alguien que lo paga.</p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-card border border-due-line bg-due-soft p-4 text-due-ink" role="status">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-due text-white" aria-hidden="true">
            <AlertIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Falta por cubrir</p>
            <p className="text-sm">
              {split.unclaimed.length > 0 ? 'Hay artículos que aún no tienen a nadie.' : 'Los extras aún no tienen a nadie.'}
            </p>
          </div>
          <span className="money shrink-0 font-display text-2xl leading-none font-semibold">{fmt(split.remainingCents)}</span>
        </div>
      )}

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

      {!covered && split.unclaimed.length > 0 && <Unclaimed units={split.unclaimed} remainingCents={split.remainingCents} fmt={fmt} />}
    </div>
  )
}

interface GroupedLine {
  key: string
  name: string
  count: number
  sharedBy: number
  cents: number
}

/** Merge per-unit lines of the same item and the same number of sharers: "Beer ×2" */
function groupLines(lines: SplitLine[]): GroupedLine[] {
  const map = new Map<string, GroupedLine>()
  for (const l of lines) {
    const key = `${l.itemId}:${l.sharedBy}`
    const g = map.get(key)
    if (g) {
      g.count += 1
      g.cents += l.cents
    } else {
      map.set(key, { key, name: l.itemName, count: 1, sharedBy: l.sharedBy, cents: l.cents })
    }
  }
  return [...map.values()]
}

function PersonRow({ person, isMe, hasExtras, fmt }: { person: ParticipantSplit; isMe: boolean; hasExtras: boolean; fmt: (c: number) => string }) {
  const [open, setOpen] = useState(false)
  const lines = groupLines(person.lines)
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
          {lines.length === 0 ? (
            <p className="py-1 text-ink-muted">Nada marcado todavía.</p>
          ) : (
            <ul>
              {lines.map((l) => (
                <li key={l.key} className="flex items-baseline justify-between gap-3 py-0.5">
                  <span className="min-w-0 text-ink-soft">
                    {l.name}
                    {l.count > 1 && <span className="money font-semibold text-ink"> ×{l.count}</span>}
                    {l.sharedBy > 1 && <span className="text-ink-muted"> · compartido entre {l.sharedBy}</span>}
                  </span>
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

function Unclaimed({ units, remainingCents, fmt }: { units: UnclaimedUnit[]; remainingCents: number; fmt: (c: number) => string }) {
  const byItem = new Map<string, { name: string; count: number; cents: number }>()
  for (const u of units) {
    const g = byItem.get(u.itemId)
    if (g) {
      g.count += 1
      g.cents += u.cents
    } else {
      byItem.set(u.itemId, { name: u.itemName, count: 1, cents: u.cents })
    }
  }
  return (
    <section aria-labelledby="unclaimed" className="rounded-card border-2 border-dashed border-due-line bg-paper p-4">
      <h2 id="unclaimed" className="flex items-center gap-2 font-semibold text-due-ink">
        <span className="h-2.5 w-2.5 rounded-full border-2 border-due" aria-hidden="true" />
        Sin asignar
      </h2>
      <ul className="mt-2 text-sm">
        {[...byItem.entries()].map(([id, g]) => (
          <li key={id} className="flex items-baseline justify-between gap-3 py-0.5">
            <span className="min-w-0 text-ink-soft">
              {g.name}
              {g.count > 1 && <span className="money font-semibold text-ink"> ×{g.count}</span>}
            </span>
            <span className="money shrink-0">{fmt(g.cents)}</span>
          </li>
        ))}
      </ul>
      <div className="money mt-2 flex items-baseline justify-between border-t border-dashed border-due-line pt-2 font-semibold text-due-ink">
        <span>Falta por cubrir</span>
        <span>{fmt(remainingCents)}</span>
      </div>
    </section>
  )
}
