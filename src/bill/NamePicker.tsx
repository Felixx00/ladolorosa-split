import type { FormEvent } from 'react'
import { useState } from 'react'
import type { Participant } from '../../shared/types'
import { btnPrimary, inputBase, Spinner } from '../components/ui'

interface Props {
  participants: Participant[]
  busy: boolean
  error: string | null
  onJoin: (name: string) => void
  onPick: (participantId: string) => void
}

/** "What's your name?" gate shown the first time this device opens a bill. */
export function NamePicker({ participants, busy, error, onJoin, onPick }: Props) {
  const [name, setName] = useState('')
  const sorted = [...participants].sort((a, b) => a.name.localeCompare(b.name))

  function submit(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || busy) return
    onJoin(trimmed)
  }

  return (
    <div className="flex flex-col gap-6 rounded-3xl bg-white p-5 shadow-sm">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor="my-name" className="text-xl font-bold">
          What’s your name?
        </label>
        <input
          id="my-name"
          className={inputBase}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Ana"
          maxLength={40}
          autoComplete="given-name"
          autoCapitalize="words"
          enterKeyHint="go"
        />
        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || !name.trim()}>
          {busy && <Spinner />} Continue
        </button>
      </form>

      {sorted.length > 0 && (
        <section aria-labelledby="already-here">
          <h2 id="already-here" className="mb-2 text-sm font-medium text-slate-600">
            Already here? Tap your name
          </h2>
          <ul className="flex flex-wrap gap-2">
            {sorted.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onPick(p.id)}
                  disabled={busy}
                  className="min-h-11 rounded-full border border-slate-300 bg-white px-4 font-medium hover:border-emerald-600 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"
                >
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
