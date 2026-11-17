// Money helpers. All amounts are integer cents.

const formatters = new Map<string, Intl.NumberFormat>()

function formatterFor(currency: string): Intl.NumberFormat {
  let f = formatters.get(currency)
  if (!f) {
    try {
      f = new Intl.NumberFormat('es-ES', { style: 'currency', currency })
    } catch {
      // Unknown currency code: plain number with 2 decimals
      f = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    }
    formatters.set(currency, f)
  }
  return f
}

/** 1234 + "EUR" -> "12,34 €" */
export function formatMoney(cents: number, currency: string): string {
  return formatterFor(currency).format(cents / 100)
}

/** 1234 -> "12,34" (Spanish decimal comma, for prefilling inputs; parseMoney reads it back) */
export function centsToInput(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  return `${sign}${whole},${frac}`
}

/**
 * Parses what a person types into a price field. Accepts "12,50", "12.50",
 * "12", "-3", "1.234,50", "1,234.50", "€ 12.50". Returns cents, or null when
 * the text is not a number. Pure string handling, no float math.
 */
export function parseMoney(input: string): number | null {
  let s = input.trim().replace(/[\s '€$£]/g, '')
  if (s === '') return null
  let negative = false
  if (s.startsWith('-') || s.startsWith('−')) {
    negative = true
    s = s.slice(1)
  }
  if (!/^[\d.,]+$/.test(s)) return null

  // The last separator is the decimal one if 1-2 digits follow it;
  // every other separator is a thousands separator.
  const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  let whole = s
  let frac = ''
  if (lastSep !== -1) {
    const after = s.slice(lastSep + 1)
    if (after.length <= 2) {
      whole = s.slice(0, lastSep)
      frac = after
    }
  }
  whole = whole.replace(/[.,]/g, '')
  if (whole === '' && frac === '') return null
  const cents = Number(whole || '0') * 100 + Number(frac.padEnd(2, '0') || '0')
  if (!Number.isSafeInteger(cents)) return null
  return negative ? -cents : cents
}

export const DEFAULT_CURRENCIES = ['EUR', 'USD', 'GBP']
