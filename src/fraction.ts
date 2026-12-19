// Exact fractions of bill units. Integers only: portions never go through floats.

/** n/d with d >= 1, always in lowest terms when built through `frac()` */
export interface Frac {
  n: number
  d: number
}

export const ZERO: Frac = { n: 0, d: 1 }

export function gcd(a: number, b: number): number {
  a = Math.abs(a)
  b = Math.abs(b)
  while (b) [a, b] = [b, a % b]
  return a || 1
}

/** Normalised fraction: lowest terms, positive denominator, 0 = 0/1 */
export function frac(n: number, d = 1): Frac {
  if (d === 0 || n === 0) return ZERO
  if (d < 0) {
    n = -n
    d = -d
  }
  const g = gcd(n, d)
  return { n: n / g, d: d / g }
}

export const whole = (k: number): Frac => frac(k, 1)
export const add = (a: Frac, b: Frac): Frac => frac(a.n * b.d + b.n * a.d, a.d * b.d)
export const sub = (a: Frac, b: Frac): Frac => frac(a.n * b.d - b.n * a.d, a.d * b.d)
/** Negative when a < b, 0 when equal, positive when a > b */
export const cmp = (a: Frac, b: Frac): number => a.n * b.d - b.n * a.d
export const eq = (a: Frac, b: Frac): boolean => cmp(a, b) === 0
export const isZero = (a: Frac): boolean => a.n === 0

/** Whole units in a non-negative fraction: 7/3 -> 2 */
export const wholePart = (a: Frac): number => Math.floor(a.n / a.d)
/** What is left after the whole units: 7/3 -> 1/3 */
export const fracPart = (a: Frac): Frac => frac(a.n % a.d, a.d)

const GLYPHS: Record<string, string> = {
  '1/2': '½',
  '1/3': '⅓',
  '2/3': '⅔',
  '1/4': '¼',
  '3/4': '¾',
  '1/5': '⅕',
  '1/6': '⅙',
}

/** Narrow no-break space between the whole part and the fraction: "1 ⅓" never wraps */
const JOIN = '\u202f'

/**
 * Human form of a fraction of units:
 * 0 -> "0", 3/1 -> "3", 1/4 -> "¼", 2/7 -> "2/7", 4/3 -> "1 ⅓", 9/7 -> "1 2/7", -1/4 -> "-¼".
 * Accepts unreduced input (2/8 -> "¼").
 */
export function formatFrac(value: Frac | number, d?: number): string {
  const f = typeof value === 'number' ? frac(value, d ?? 1) : frac(value.n, value.d)
  if (f.n === 0) return '0'
  const sign = f.n < 0 ? '-' : ''
  const abs = frac(Math.abs(f.n), f.d)
  const w = wholePart(abs)
  const rest = fracPart(abs)
  if (rest.n === 0) return `${sign}${w}`
  const key = `${rest.n}/${rest.d}`
  const part = GLYPHS[key] ?? key
  return w === 0 ? `${sign}${part}` : `${sign}${w}${JOIN}${part}`
}
