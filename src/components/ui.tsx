import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

// Shared class strings so buttons look the same everywhere.
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600'

export const btnPrimary = `inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 text-base font-semibold text-white shadow-sm hover:bg-emerald-700 active:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`

export const btnSecondary = `inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 text-base font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`

export const btnGhost = `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 font-medium text-emerald-700 hover:bg-emerald-50 active:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`

export const inputBase = `block w-full min-h-12 rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/30`

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/** Full-screen centered message (not found, load error...) */
export function MessageScreen({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-4 px-4 py-10 text-center">
      <h1 className="text-2xl font-bold">{title}</h1>
      {text && <p className="text-slate-600">{text}</p>}
      {children}
      <Link to="/" className={btnSecondary}>
        Go home
      </Link>
    </main>
  )
}

export function LoadingScreen({ label = 'Loading…' }: { label?: string }) {
  return (
    <main className="flex min-h-full items-center justify-center gap-3 text-slate-500" role="status">
      <Spinner />
      <span>{label}</span>
    </main>
  )
}
