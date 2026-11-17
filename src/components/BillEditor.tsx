import type { FormEvent } from 'react'
import { useId, useMemo, useState } from 'react'
import type { ItemInput } from '../../shared/types'
import { centsToInput, DEFAULT_CURRENCIES, formatMoney, parseMoney } from '../money'
import { AlertIcon, MinusIcon, PlusIcon, TrashIcon } from './Icons'
import { btnGhost, btnPrimary, inputBase, Spinner } from './ui'

export interface BillEditorValues {
  title: string
  currency: string
  extraCents: number
  items: ItemInput[]
}

interface Props {
  initial: BillEditorValues
  /** Grand total printed on the bill (from a scan), used as a sanity check */
  scanTotalCents?: number | null
  /** itemId -> unit indexes that somebody has claimed (edit mode only) */
  claimedUnits?: Record<string, number[]>
  submitLabel: string
  busy: boolean
  error?: string | null
  onSubmit: (values: BillEditorValues) => void
}

interface Row {
  key: string
  id?: string
  name: string
  quantity: number
  priceText: string
}

let rowCounter = 0
const newKey = () => `row-${++rowCounter}`

const blankRow = (): Row => ({ key: newKey(), name: '', quantity: 1, priceText: '' })

function toRows(items: ItemInput[]): Row[] {
  if (items.length === 0) return [blankRow()]
  return items.map((it) => ({
    key: newKey(),
    id: it.id,
    name: it.name,
    quantity: Math.max(1, Math.round(it.quantity) || 1),
    priceText: centsToInput(it.unitPriceCents),
  }))
}

const isBlank = (r: Row) => r.name.trim() === '' && r.priceText.trim() === ''

/**
 * Title, item rows, extras and currency, with a live total.
 * Used by the "new bill" screen and the "edit bill" screen.
 */
export function BillEditor({ initial, scanTotalCents, claimedUnits, submitLabel, busy, error, onSubmit }: Props) {
  const uid = useId()
  const [title, setTitle] = useState(initial.title)
  const [currency, setCurrency] = useState(initial.currency || 'EUR')
  const [rows, setRows] = useState<Row[]>(() => toRows(initial.items))
  const [extraIsDiscount, setExtraIsDiscount] = useState(initial.extraCents < 0)
  const [extraText, setExtraText] = useState(initial.extraCents === 0 ? '' : centsToInput(Math.abs(initial.extraCents)))
  const [showErrors, setShowErrors] = useState(false)

  const currencies = useMemo(() => {
    const list = [...DEFAULT_CURRENCIES]
    for (const c of [initial.currency, currency]) {
      if (c && !list.includes(c)) list.push(c)
    }
    return list
  }, [initial.currency, currency])

  const extraParsed = parseMoney(extraText)
  const extraValid = extraText.trim() === '' || extraParsed !== null
  // A typed minus sign also means discount
  const extraCents = extraParsed === null ? 0 : extraIsDiscount ? -Math.abs(extraParsed) : extraParsed

  const itemsTotal = rows.reduce((sum, r) => sum + r.quantity * (parseMoney(r.priceText) ?? 0), 0)
  const total = itemsTotal + extraCents
  const fmt = (c: number) => formatMoney(c, currency)

  const rowErrors = rows.map((r) => {
    if (isBlank(r)) return null
    const nameErr = r.name.trim() === '' ? 'Add a name' : null
    const price = parseMoney(r.priceText)
    const priceErr = price === null ? 'Enter a price' : price < 0 ? 'Price can’t be negative' : null
    return nameErr || priceErr ? { name: nameErr, price: priceErr } : null
  })
  const filledRows = rows.filter((r) => !isBlank(r))
  const formValid = filledRows.length > 0 && rowErrors.every((e) => e === null) && extraValid

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  function changeQuantity(row: Row, delta: number) {
    const next = Math.max(1, Math.min(99, row.quantity + delta))
    if (next === row.quantity) return
    if (delta < 0 && row.id) {
      const lost = (claimedUnits?.[row.id] ?? []).filter((u) => u >= next)
      if (
        lost.length > 0 &&
        !window.confirm(
          `Someone already claimed ${row.name || 'this item'}. Lowering the quantity to ${next} removes the claims on the extra unit. Continue?`,
        )
      ) {
        return
      }
    }
    updateRow(row.key, { quantity: next })
  }

  function removeRow(row: Row) {
    if (row.id && (claimedUnits?.[row.id]?.length ?? 0) > 0) {
      if (!window.confirm(`People already claimed ${row.name || 'this item'}. Remove it and their claims?`)) return
    }
    setRows((rs) => {
      const next = rs.filter((r) => r.key !== row.key)
      return next.length === 0 ? [blankRow()] : next
    })
  }

  function addRow() {
    const row = blankRow()
    setRows((rs) => [...rs, row])
    // Focus the new name field once it is rendered
    requestAnimationFrame(() => document.getElementById(`${uid}-name-${row.key}`)?.focus())
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setShowErrors(true)
    if (!formValid || busy) return
    const items: ItemInput[] = filledRows.map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      name: r.name.trim(),
      quantity: r.quantity,
      unitPriceCents: parseMoney(r.priceText) ?? 0,
    }))
    onSubmit({
      title: title.trim() || defaultTitle(),
      currency,
      extraCents,
      items,
    })
  }

  const scanMismatch = scanTotalCents != null && scanTotalCents !== total

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={`${uid}-title`} className="mb-1 block text-sm font-medium text-slate-700">
            Title
          </label>
          <input
            id={`${uid}-title`}
            className={inputBase}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={defaultTitle()}
            maxLength={80}
            autoComplete="off"
          />
        </div>
        <div className="w-24 shrink-0">
          <label htmlFor={`${uid}-currency`} className="mb-1 block text-sm font-medium text-slate-700">
            Currency
          </label>
          <select
            id={`${uid}-currency`}
            className={`${inputBase} pr-1`}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium text-slate-700">Items</legend>
        {rows.map((row, i) => {
          const err = showErrors ? rowErrors[i] : null
          return (
            <div key={row.key} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`${uid}-name-${row.key}`} className="sr-only">
                    Item {i + 1} name
                  </label>
                  <input
                    id={`${uid}-name-${row.key}`}
                    className={`${inputBase} ${err?.name ? 'border-red-500' : ''}`}
                    value={row.name}
                    onChange={(e) => updateRow(row.key, { name: e.target.value })}
                    placeholder="Item name"
                    maxLength={100}
                    autoComplete="off"
                    aria-invalid={err?.name ? true : undefined}
                  />
                  {err?.name && <p className="mt-1 text-sm text-red-600">{err.name}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => removeRow(row)}
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-emerald-600"
                  aria-label={`Remove ${row.name || `item ${i + 1}`}`}
                >
                  <TrashIcon />
                </button>
              </div>
              <div className="mt-2 flex items-start gap-2">
                <div
                  className="flex shrink-0 items-center rounded-xl border border-slate-300"
                  role="group"
                  aria-label="Quantity"
                >
                  <button
                    type="button"
                    onClick={() => changeQuantity(row, -1)}
                    disabled={row.quantity <= 1}
                    className="inline-flex h-12 w-11 items-center justify-center rounded-l-xl text-slate-700 hover:bg-slate-50 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-emerald-600"
                    aria-label="Decrease quantity"
                  >
                    <MinusIcon />
                  </button>
                  <span className="w-8 text-center text-base font-semibold tabular-nums" aria-live="polite">
                    {row.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => changeQuantity(row, 1)}
                    disabled={row.quantity >= 99}
                    className="inline-flex h-12 w-11 items-center justify-center rounded-r-xl text-slate-700 hover:bg-slate-50 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-emerald-600"
                    aria-label="Increase quantity"
                  >
                    <PlusIcon />
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <label htmlFor={`${uid}-price-${row.key}`} className="sr-only">
                    Item {i + 1} unit price
                  </label>
                  <div className="relative">
                    <input
                      id={`${uid}-price-${row.key}`}
                      className={`${inputBase} pr-12 text-right tabular-nums ${err?.price ? 'border-red-500' : ''}`}
                      value={row.priceText}
                      onChange={(e) => updateRow(row.key, { priceText: e.target.value })}
                      inputMode="decimal"
                      placeholder="0.00"
                      autoComplete="off"
                      aria-invalid={err?.price ? true : undefined}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">
                      {currency}
                    </span>
                  </div>
                  {err?.price && <p className="mt-1 text-right text-sm text-red-600">{err.price}</p>}
                  {row.quantity > 1 && parseMoney(row.priceText) !== null && (
                    <p className="mt-1 text-right text-xs text-slate-500">
                      Price per unit · line total {fmt(row.quantity * (parseMoney(row.priceText) ?? 0))}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )
        })}
        <button type="button" onClick={addRow} className={`${btnGhost} self-start`}>
          <PlusIcon /> Add item
        </button>
        {showErrors && filledRows.length === 0 && <p className="text-sm text-red-600">Add at least one item.</p>}
      </fieldset>

      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="mb-2 flex items-center justify-between gap-2">
          <label htmlFor={`${uid}-extra`} className="text-sm font-medium text-slate-700">
            Extras (tax, tip, service)
          </label>
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm" role="group" aria-label="Extras type">
            <button
              type="button"
              onClick={() => setExtraIsDiscount(false)}
              aria-pressed={!extraIsDiscount}
              className={`min-h-9 rounded-md px-2.5 font-medium ${!extraIsDiscount ? 'bg-white shadow-sm' : 'text-slate-500'}`}
            >
              + Add
            </button>
            <button
              type="button"
              onClick={() => setExtraIsDiscount(true)}
              aria-pressed={extraIsDiscount}
              className={`min-h-9 rounded-md px-2.5 font-medium ${extraIsDiscount ? 'bg-white shadow-sm' : 'text-slate-500'}`}
            >
              − Discount
            </button>
          </div>
        </div>
        <div className="relative">
          <input
            id={`${uid}-extra`}
            className={`${inputBase} pr-12 text-right tabular-nums ${!extraValid && showErrors ? 'border-red-500' : ''}`}
            value={extraText}
            onChange={(e) => {
              const v = e.target.value
              // Typing a minus sign switches to discount
              if (/^\s*[-−]/.test(v)) {
                setExtraIsDiscount(true)
                setExtraText(v.replace(/^\s*[-−]/, ''))
              } else {
                setExtraText(v)
              }
            }}
            inputMode="decimal"
            placeholder="0.00"
            autoComplete="off"
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">
            {currency}
          </span>
        </div>
        {!extraValid && showErrors && <p className="mt-1 text-sm text-red-600">Enter an amount or leave it empty.</p>}
      </div>

      <div className="rounded-2xl bg-slate-900 px-4 py-3 text-white">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-slate-300">Items</span>
          <span className="tabular-nums">{fmt(itemsTotal)}</span>
        </div>
        {extraCents !== 0 && (
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-slate-300">{extraCents < 0 ? 'Discount' : 'Extras'}</span>
            <span className="tabular-nums">{fmt(extraCents)}</span>
          </div>
        )}
        <div className="mt-1 flex items-baseline justify-between text-lg font-semibold">
          <span>Total</span>
          <span className="tabular-nums" aria-live="polite">
            {fmt(total)}
          </span>
        </div>
      </div>

      {scanMismatch && (
        <div className="flex gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
          <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
          <p>
            The bill says <strong>{fmt(scanTotalCents)}</strong>, items add up to <strong>{fmt(total)}</strong> — check
            the list.
          </p>
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
        {busy && <Spinner />}
        {submitLabel}
      </button>
    </form>
  )
}

function defaultTitle(): string {
  const d = new Date()
  return `Bill ${d.toLocaleDateString('en', { day: 'numeric', month: 'short' })}`
}
