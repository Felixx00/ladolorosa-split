import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { TableMark } from './Icons'

// Shared class strings so controls look the same everywhere. Colours come from the @theme tokens in index.css.
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

export const btnPrimary = `press inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-primary px-5 text-base font-semibold text-white shadow-raised hover:bg-primary-strong disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${focus}`

export const btnSecondary = `press inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-line-strong bg-paper px-5 text-base font-semibold text-ink shadow-card hover:border-ink-muted hover:bg-white disabled:cursor-not-allowed disabled:opacity-45 ${focus}`

export const btnGhost = `press inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-control px-3 font-semibold text-primary hover:bg-primary-tint active:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-45 ${focus}`

export const inputBase = `block w-full min-h-12 rounded-control border border-line-strong bg-paper px-3.5 text-base text-ink shadow-[inset_0_1px_2px_rgb(42_33_27/0.05)] placeholder:text-ink-muted/70 transition-[border-color,box-shadow] focus:border-primary focus:outline-none focus:ring-3 focus:ring-primary/20 aria-invalid:border-danger aria-invalid:focus:ring-danger/20`

export const labelBase = 'mb-1.5 block text-sm font-semibold text-ink-soft'

/** Small uppercase heading above a group */
export const eyebrow = 'text-xs font-bold tracking-[0.08em] text-ink-muted uppercase'

export const card = 'rounded-card border border-line bg-paper shadow-card'

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21.5 12A9.5 9.5 0 0 0 12 2.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/** Full-screen centered message (not found, load error...) */
export function MessageScreen({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-4 px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))] text-center">
      <TableMark className="mb-2 h-28 w-28" />
      <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
      {text && <p className="max-w-xs text-ink-soft">{text}</p>}
      <div className="mt-2 flex w-full max-w-xs flex-col gap-3">
        {children}
        <Link to="/" className={btnSecondary}>
          Volver al inicio
        </Link>
      </div>
    </main>
  )
}

/** Skeleton of a bill-like screen while data loads */
export function LoadingScreen({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div className="min-h-full" role="status" aria-live="polite">
      <div className="border-b border-line bg-page pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3" aria-hidden="true">
          <span className="h-9 w-9 rounded-full bg-sunken animate-shimmer" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="h-4 w-2/5 rounded-full bg-sunken animate-shimmer" />
            <span className="h-3 w-1/4 rounded-full bg-sunken animate-shimmer" />
          </span>
        </div>
      </div>
      <div className="mx-auto flex max-w-md flex-col gap-2.5 px-4 pt-5" aria-hidden="true">
        <span className="mb-2 h-11 rounded-control bg-sunken animate-shimmer" />
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className={`${card} flex items-center gap-3 p-4`} style={{ animationDelay: `${i * 80}ms` }}>
            <span className="h-7 w-7 rounded-full bg-sunken animate-shimmer" />
            <span className="flex flex-1 flex-col gap-2">
              <span className="h-3.5 rounded-full bg-sunken animate-shimmer" style={{ width: `${70 - i * 9}%` }} />
              <span className="h-3 w-1/3 rounded-full bg-sunken animate-shimmer" />
            </span>
            <span className="h-3.5 w-12 rounded-full bg-sunken animate-shimmer" />
          </span>
        ))}
        <span className="mt-2 flex items-center justify-center gap-2 text-sm text-ink-muted">
          <Spinner className="h-4 w-4" /> {label}
        </span>
      </div>
    </div>
  )
}
