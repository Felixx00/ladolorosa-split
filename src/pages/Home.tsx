import type { FormEvent } from 'react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiRequestError, api, getToken, setToken } from '../api'
import { PlusIcon } from '../components/Icons'
import { btnPrimary, inputBase, Spinner } from '../components/ui'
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
    <main className="mx-auto flex min-h-full max-w-md flex-col gap-8 px-4 pt-10 pb-10">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Bill Splitter</h1>
        <p className="mt-1 text-slate-600">Scan the bill, share the link, everyone picks what they had.</p>
      </header>

      {status === 'checking' && (
        <div className="flex items-center gap-2 text-slate-500" role="status">
          <Spinner /> Checking…
        </div>
      )}
      {status === 'out' && <PasswordForm onSuccess={() => setStatus('in')} />}
      {status === 'in' && (
        <Link to="/new" className={`${btnPrimary} min-h-14 w-full text-lg`}>
          <PlusIcon className="h-6 w-6" /> New bill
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
          ? 'That password is not right.'
          : 'Could not check the password. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="group-password" className="text-sm font-medium text-slate-700">
        Group password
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
        <p id="password-error" className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || !password}>
        {busy && <Spinner />} Enter
      </button>
      <p className="text-sm text-slate-500">Only needed to create bills. Got a link from a friend? Just open it.</p>
    </form>
  )
}

function RecentBills() {
  const [bills] = useState(getRecentBills)
  if (bills.length === 0) return null
  return (
    <section aria-labelledby="recent-heading">
      <h2 id="recent-heading" className="mb-2 text-sm font-semibold tracking-wide text-slate-500 uppercase">
        Recent bills
      </h2>
      <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {bills.map((b) => (
          <li key={b.id}>
            <Link
              to={`/b/${b.id}`}
              className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
            >
              <span className="truncate font-medium">{b.title || 'Untitled bill'}</span>
              <span className="shrink-0 text-sm text-slate-500">
                {new Date(b.date).toLocaleDateString('en', { day: 'numeric', month: 'short' })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
