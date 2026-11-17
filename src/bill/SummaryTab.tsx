import { useState } from 'react'
import type { ParticipantSplit, SplitLine, SplitResult, UnclaimedUnit } from '../../shared/types'
import { CheckIcon, ChevronDownIcon } from '../components/Icons'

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
    <div className="flex flex-col gap-5">
      <section aria-labelledby="per-person">
        <h2 id="per-person" className="mb-2 px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
          Who pays what
        </h2>
        {people.length === 0 ? (
          <p className="rounded-2xl bg-white p-4 text-slate-500">Nobody has joined yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm">
            {people.map((p) => (
              <PersonRow key={p.participantId} person={p} isMe={p.participantId === me} hasExtras={extraCents !== 0} fmt={fmt} />
            ))}
          </ul>
        )}
      </section>

      {covered ? (
        <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800" role="status">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
            <CheckIcon className="h-5 w-5" />
          </span>
          <p className="font-semibold">Everything is covered</p>
        </div>
      ) : (
        <Unclaimed units={split.unclaimed} remainingCents={split.remainingCents} fmt={fmt} />
      )}

      <div className="rounded-2xl bg-slate-900 px-4 py-3 text-white">
        <div className="flex items-baseline justify-between text-sm text-slate-300">
          <span>Items</span>
          <span className="tabular-nums">{fmt(split.itemsTotalCents)}</span>
        </div>
        {extraCents !== 0 && (
          <div className="flex items-baseline justify-between text-sm text-slate-300">
            <span>{extraCents < 0 ? 'Discount' : 'Extras'}</span>
            <span className="tabular-nums">{fmt(extraCents)}</span>
          </div>
        )}
        <div className="mt-1 flex items-baseline justify-between text-lg font-semibold">
          <span>Bill total</span>
          <span className="tabular-nums">{fmt(split.billTotalCents)}</span>
        </div>
      </div>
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
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
      >
        <span className="min-w-0 flex-1 truncate font-medium">
          {person.name}
          {isMe && <span className="ml-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">you</span>}
        </span>
        <span className={`font-semibold tabular-nums ${person.totalCents === 0 ? 'text-slate-400' : ''}`}>{fmt(person.totalCents)}</span>
        <ChevronDownIcon className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={panelId} className="bg-slate-50 px-4 pt-1 pb-3 text-sm">
          {lines.length === 0 ? (
            <p className="py-1 text-slate-500">Nothing claimed yet.</p>
          ) : (
            <ul>
              {lines.map((l) => (
                <li key={l.key} className="flex items-baseline justify-between gap-3 py-1">
                  <span className="min-w-0">
                    {l.name}
                    {l.count > 1 && ` ×${l.count}`}
                    {l.sharedBy > 1 && <span className="text-slate-500"> · shared by {l.sharedBy}</span>}
                  </span>
                  <span className="shrink-0 tabular-nums">{fmt(l.cents)}</span>
                </li>
              ))}
            </ul>
          )}
          {(hasExtras || person.extraCents !== 0) && (
            <div className="flex items-baseline justify-between gap-3 border-t border-slate-200 py-1 text-slate-600">
              <span>Share of {person.extraCents < 0 ? 'discount' : 'extras'}</span>
              <span className="tabular-nums">{fmt(person.extraCents)}</span>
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
    <section aria-labelledby="unclaimed" className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
      <h2 id="unclaimed" className="font-semibold text-amber-900">
        Not claimed yet
      </h2>
      {byItem.size > 0 ? (
        <ul className="mt-2 text-sm text-amber-900">
          {[...byItem.entries()].map(([id, g]) => (
            <li key={id} className="flex items-baseline justify-between gap-3 py-0.5">
              <span>
                {g.name}
                {g.count > 1 && ` ×${g.count}`}
              </span>
              <span className="tabular-nums">{fmt(g.cents)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-amber-900">All items are claimed; the extras still need someone to pay them.</p>
      )}
      <div className="mt-2 flex items-baseline justify-between border-t border-amber-200 pt-2 font-semibold text-amber-900">
        <span>Still to cover</span>
        <span className="tabular-nums">{fmt(remainingCents)}</span>
      </div>
    </section>
  )
}
