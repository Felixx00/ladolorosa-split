import type { FormEvent } from 'react'
import { useId, useMemo, useState } from 'react'
import type { ItemInput } from '../../shared/types'
import type { Frac } from '../fraction'
import { cmp, whole } from '../fraction'
import { centsToInput, DEFAULT_CURRENCIES, formatMoney, parseMoney } from '../money'
import { AlertIcon, MinusIcon, PlusIcon, TrashIcon } from './Icons'
import { btnPrimary, inputBase, labelBase, Spinner } from './ui'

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
  /** itemId -> the portions people have saved on that line (edit mode only) */
  claimedPortions?: Record<string, Frac[]>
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

const stepBtn =
  'press inline-flex h-[2.875rem] w-10 items-center justify-center text-ink-soft hover:bg-sunken hover:text-ink disabled:opacity-30 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary'

/**
 * Title, item rows, extras and currency, with a live total.
 * Used by the "new bill" screen and the "edit bill" screen.
 */
export function BillEditor({ initial, scanTotalCents, claimedPortions, submitLabel, busy, error, onSubmit }: Props) {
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
    const nameErr = r.name.trim() === '' ? 'Ponle un nombre' : null
    const price = parseMoney(r.priceText)
    const priceErr = price === null ? 'Pon un precio' : price < 0 ? 'El precio no puede ser negativo' : null
    return nameErr || priceErr ? { name: nameErr, price: priceErr } : null
  })
  const filledRows = rows.filter((r) => !isBlank(r))
  const formValid = filledRows.length > 0 && rowErrors.every((e) => e === null) && extraValid
  const unitCount = filledRows.reduce((n, r) => n + r.quantity, 0)

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  function changeQuantity(row: Row, delta: number) {
    const next = Math.max(1, Math.min(99, row.quantity + delta))
    if (next === row.quantity) return
    if (delta < 0 && row.id) {
      const tooBig = (claimedPortions?.[row.id] ?? []).some((f) => cmp(f, whole(next)) > 0)
      if (
        tooBig &&
        !window.confirm(
          `Alguien ha marcado más de ${next} de ${row.name ? `«${row.name}»` : 'este artículo'}. Si bajas la cantidad, tendrá que revisar lo suyo. ¿Continuar?`,
        )
      ) {
        return
      }
    }
    updateRow(row.key, { quantity: next })
  }

  function removeRow(row: Row) {
    if (row.id && (claimedPortions?.[row.id]?.length ?? 0) > 0) {
      if (!window.confirm(`Ya hay gente que ha marcado ${row.name ? `«${row.name}»` : 'este artículo'}. ¿Quitarlo junto con lo que han marcado?`)) return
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
    <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={`${uid}-title`} className={labelBase}>
            Título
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
          <label htmlFor={`${uid}-currency`} className={labelBase}>
            Moneda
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

      <fieldset className="flex min-w-0 flex-col gap-2.5">
        <legend className="mb-2.5 text-sm font-semibold text-ink-soft">Artículos</legend>
        {/* Column hints so quantity and price read like a table */}
        <div className="-mt-1 flex items-center gap-2 px-3 text-xs font-semibold tracking-wide text-ink-muted uppercase" aria-hidden="true">
          <span className="w-[6.875rem] text-center">Cant.</span>
          <span className="flex-1 text-right">Precio unidad</span>
        </div>
        {rows.map((row, i) => {
          const err = showErrors ? rowErrors[i] : null
          const price = parseMoney(row.priceText)
          return (
            <div key={row.key} className="rounded-card border border-line bg-paper p-2.5 shadow-card">
              <div className="flex items-start gap-1.5">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`${uid}-name-${row.key}`} className="sr-only">
                    Nombre del artículo {i + 1}
                  </label>
                  <input
                    id={`${uid}-name-${row.key}`}
                    className={`${inputBase} font-semibold`}
                    value={row.name}
                    onChange={(e) => updateRow(row.key, { name: e.target.value })}
                    placeholder="Nombre del artículo"
                    maxLength={100}
                    autoComplete="off"
                    aria-invalid={err?.name ? true : undefined}
                  />
                  {err?.name && <p className="mt-1 px-1 text-sm font-medium text-danger">{err.name}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => removeRow(row)}
                  className="press inline-flex h-12 w-11 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-primary"
                  aria-label={`Quitar ${row.name || `artículo ${i + 1}`}`}
                >
                  <TrashIcon />
                </button>
              </div>
              <div className="mt-2 flex items-start gap-2">
                <div
                  className="flex shrink-0 items-center overflow-hidden rounded-control border border-line-strong bg-page"
                  role="group"
                  aria-label="Cantidad"
                >
                  <button type="button" onClick={() => changeQuantity(row, -1)} disabled={row.quantity <= 1} className={stepBtn} aria-label="Reducir cantidad">
                    <MinusIcon className="h-4 w-4" />
                  </button>
                  <span className="money w-7 text-center text-base font-bold" aria-live="polite">
                    {row.quantity}
                  </span>
                  <button type="button" onClick={() => changeQuantity(row, 1)} disabled={row.quantity >= 99} className={stepBtn} aria-label="Aumentar cantidad">
                    <PlusIcon className="h-4 w-4" />
                  </button>
                </div>
                <span className="mt-3 text-ink-muted" aria-hidden="true">
                  ×
                </span>
                <div className="min-w-0 flex-1">
                  <label htmlFor={`${uid}-price-${row.key}`} className="sr-only">
                    Precio por unidad del artículo {i + 1}
                  </label>
                  <div className="relative">
                    <input
                      id={`${uid}-price-${row.key}`}
                      className={`${inputBase} money pr-12 text-right font-semibold`}
                      value={row.priceText}
                      onChange={(e) => updateRow(row.key, { priceText: e.target.value })}
                      inputMode="decimal"
                      placeholder="0,00"
                      autoComplete="off"
                      aria-invalid={err?.price ? true : undefined}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-ink-muted">
                      {currency}
                    </span>
                  </div>
                  {err?.price && <p className="mt-1 text-right text-sm font-medium text-danger">{err.price}</p>}
                </div>
              </div>
              {row.quantity > 1 && price !== null && (
                <p className="money mt-1.5 flex justify-between px-1 text-xs text-ink-muted">
                  <span>Precio por unidad</span>
                  <span>
                    Total línea <strong className="font-semibold text-ink-soft">{fmt(row.quantity * price)}</strong>
                  </span>
                </p>
              )}
            </div>
          )
        })}
        <button
          type="button"
          onClick={addRow}
          className="press flex min-h-12 items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong font-semibold text-primary hover:border-primary hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <PlusIcon /> Añadir artículo
        </button>
        {showErrors && filledRows.length === 0 && <p className="text-sm font-medium text-danger">Añade al menos un artículo.</p>}
      </fieldset>

      <div className="rounded-card border border-line bg-paper p-3 shadow-card">
        <div className="mb-2 flex items-center justify-between gap-2">
          <label htmlFor={`${uid}-extra`} className="text-sm font-semibold text-ink-soft">
            Extras <span className="font-normal text-ink-muted">(IVA, propina, servicio)</span>
          </label>
          <div className="flex shrink-0 rounded-[0.625rem] bg-sunken p-0.5 text-sm" role="group" aria-label="Tipo de extra">
            <button
              type="button"
              onClick={() => setExtraIsDiscount(false)}
              aria-pressed={!extraIsDiscount}
              className={`press min-h-9 rounded-lg px-2.5 font-semibold focus-visible:outline-2 focus-visible:outline-primary ${!extraIsDiscount ? 'bg-paper text-ink shadow-card' : 'text-ink-muted'}`}
            >
              + Sumar
            </button>
            <button
              type="button"
              onClick={() => setExtraIsDiscount(true)}
              aria-pressed={extraIsDiscount}
              className={`press min-h-9 rounded-lg px-2.5 font-semibold focus-visible:outline-2 focus-visible:outline-primary ${extraIsDiscount ? 'bg-paper text-ink shadow-card' : 'text-ink-muted'}`}
            >
              − Descuento
            </button>
          </div>
        </div>
        <div className="relative">
          <input
            id={`${uid}-extra`}
            className={`${inputBase} money pr-12 text-right font-semibold`}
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
            placeholder="0,00"
            autoComplete="off"
            aria-invalid={!extraValid && showErrors ? true : undefined}
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-ink-muted">
            {currency}
          </span>
        </div>
        {!extraValid && showErrors && <p className="mt-1 text-sm font-medium text-danger">Pon un importe o déjalo vacío.</p>}
      </div>

      {/* Bottom of the receipt */}
      <div className="drop-shadow-[0_1px_1.5px_rgb(42_33_27/0.16)]">
      <div className="edge-bottom bg-paper">
        <div className="px-4 pt-4 pb-4">
          <div className="money flex items-baseline justify-between py-0.5 text-sm text-ink-soft">
            <span>
              Artículos{unitCount > 0 && <span className="text-ink-muted"> · {filledRows.length} {filledRows.length === 1 ? 'línea' : 'líneas'}</span>}
            </span>
            <span>{fmt(itemsTotal)}</span>
          </div>
          {extraCents !== 0 && (
            <div className="money flex items-baseline justify-between py-0.5 text-sm text-ink-soft">
              <span>{extraCents < 0 ? 'Descuento' : 'Extras'}</span>
              <span>{fmt(extraCents)}</span>
            </div>
          )}
          <div className="rule-dashed my-2.5" aria-hidden="true" />
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-bold tracking-[0.08em] uppercase">Total</span>
            <span className="money font-display text-[1.75rem] leading-none font-semibold" aria-live="polite">
              {fmt(total)}
            </span>
          </div>
          {scanTotalCents != null && !scanMismatch && (
            <p className="mt-2 text-right text-xs font-medium text-ok-ink">Coincide con el total de la cuenta</p>
          )}
        </div>
      </div>
      </div>

      {scanMismatch && (
        <div className="-mt-2 flex gap-2.5 rounded-control border border-due-line bg-due-soft p-3.5 text-sm text-due-ink" role="status">
          <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
          <p>
            La cuenta dice <strong className="money">{fmt(scanTotalCents)}</strong>, pero los artículos suman{' '}
            <strong className="money">{fmt(total)}</strong>. Revisa la lista.
          </p>
        </div>
      )}

      {error && (
        <p className="flex gap-2.5 rounded-control border border-danger/25 bg-danger-soft p-3.5 text-sm font-medium text-danger" role="alert">
          <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
          {error}
        </p>
      )}

      <button type="submit" className={`${btnPrimary} min-h-14 w-full text-lg`} disabled={busy}>
        {busy && <Spinner />}
        {submitLabel}
      </button>
    </form>
  )
}

function defaultTitle(): string {
  const d = new Date()
  return `Cuenta ${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`
}
