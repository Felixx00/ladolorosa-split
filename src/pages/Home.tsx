import type { FormEvent } from 'react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiRequestError, api, getToken, setToken } from '../api'
import { AlertIcon, ChevronRightIcon, PlusIcon, ReceiptIcon, TableMark } from '../components/Icons'
import { btnPrimary, card, eyebrow, inputBase, Spinner } from '../components/ui'
import { getRecentBills } from '../storage'

type AuthStatus = 'checking' | 'in' | 'out'

export function Home() {
  const [status, setStatus] = useState<AuthStatus>(() => (getToken() ? 'checking' : 'out'))

  useEffect(() => {
    const token = getToken()
    if (!token) return
    let cancelled = false
    api.checkToken(token).then(
      () => !cancelled && setStatus('in'),
      (err: unknown) => {
        if (cancelled) return
        if (err instanceof ApiRequestError && err.status === 401) {
          setToken(null)
          setStatus('out')
        } else {
          // Offline or server hiccup: trust the stored token, creating will re-check it
          setStatus('in')
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col gap-8 px-5 pt-[max(2.5rem,calc(env(safe-area-inset-top)+1.5rem))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <header className="flex flex-col items-center text-center">
        <TableMark className="h-28 w-28" />
        <h1 className="mt-4 font-display text-[2.5rem] leading-none font-semibold tracking-tight">Bill Splitter</h1>
        <p className="mt-3 max-w-[18rem] text-ink-soft">Se acabó la cena. Haz una foto a la cuenta, comparte el enlace y que cada uno marque lo suyo.</p>
        <ol className="mt-5 flex items-center gap-2 text-xs font-semibold text-ink-soft" aria-label="Cómo funciona">
          {['Escanea', 'Comparte', 'Elige'].map((step, i) => (
            <li key={step} className="flex items-center gap-2">
              {i > 0 && <span className="h-px w-4 bg-line-strong" aria-hidden="true" />}
              <span className="money flex h-5 w-5 items-center justify-center rounded-full bg-sunken text-[0.6875rem] text-ink">
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </header>

      {status === 'checking' && (
        <div className="flex min-h-14 items-center justify-center gap-2 text-ink-muted" role="status">
          <Spinner /> Comprobando…
        </div>
      )}
      {status === 'out' && <PasswordForm onSuccess={() => setStatus('in')} />}
      {status === 'in' && (
        <Link to="/new" className={`${btnPrimary} min-h-14 w-full animate-rise text-lg`}>
          <PlusIcon className="h-6 w-6" /> Nueva cuenta
        </Link>
      )}

      <RecentBills />
    </main>
  )
}

function PasswordForm({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!password || busy) return
    setBusy(true)
    setError(null)
    try {
      const { token } = await api.login(password)
      setToken(token)
      onSuccess()
    } catch (err) {
      setError(
        err instanceof ApiRequestError && err.code === 'unauthorized'
          ? 'Esa contraseña no es correcta.'
          : 'No se pudo comprobar la contraseña. Vuelve a intentarlo.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className={`${card} flex flex-col gap-3 p-5`}>
      <label htmlFor="group-password" className="font-display text-lg font-semibold">
        Contraseña del grupo
      </label>
      <input
        id="group-password"
        type="password"
        className={inputBase}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        aria-describedby={error ? 'password-error' : undefined}
        aria-invalid={error ? true : undefined}
      />
      {error && (
        <p id="password-error" className="flex items-start gap-2 text-sm font-medium text-danger" role="alert">
          <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
      <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || !password}>
        {busy && <Spinner />} Entrar
      </button>
      <p className="text-sm text-ink-muted">Solo hace falta para crear cuentas. ¿Te han pasado un enlace? Ábrelo y listo.</p>
    </form>
  )
}

function RecentBills() {
  const [bills] = useState(getRecentBills)
  if (bills.length === 0) {
    return (
      <p className="rounded-card border border-dashed border-line-strong px-5 py-6 text-center text-sm text-ink-muted">
        Aquí verás las cuentas que crees o abras en este móvil.
      </p>
    )
  }
  return (
    <section aria-labelledby="recent-heading">
      <h2 id="recent-heading" className={`${eyebrow} mb-3 px-1`}>
        Cuentas recientes
      </h2>
      <ul className="flex flex-col gap-2">
        {bills.map((b) => (
          <li key={b.id}>
            <Link
              to={`/b/${b.id}`}
              className={`${card} press flex min-h-16 items-center gap-3 px-3.5 py-3 hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-primary-tint text-primary" aria-hidden="true">
                <ReceiptIcon />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{b.title || 'Cuenta sin título'}</span>
                <span className="block text-sm text-ink-muted">
                  {new Date(b.date).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}
                </span>
              </span>
              <ChevronRightIcon className="h-5 w-5 shrink-0 text-ink-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
