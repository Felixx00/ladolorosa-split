import type { FormEvent } from 'react'
import { useState } from 'react'
import type { Participant } from '../../shared/types'
import { Avatar } from '../components/Avatar'
import { btnPrimary, card, inputBase, Spinner } from '../components/ui'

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
    <div className={`${card} flex animate-rise flex-col gap-6 p-5`}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div>
          <label htmlFor="my-name" className="font-display text-2xl font-semibold tracking-tight">
            ¿Cómo te llamas?
          </label>
          <p className="mt-1 text-sm text-ink-soft">Así tus amigos sabrán qué has tomado. No hace falta registrarse.</p>
        </div>
        <input
          id="my-name"
          className={inputBase}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Por ejemplo, Ana"
          maxLength={40}
          autoComplete="given-name"
          autoCapitalize="words"
          enterKeyHint="go"
        />
        {error && (
          <p className="text-sm font-medium text-danger" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || !name.trim()}>
          {busy && <Spinner />} Continuar
        </button>
      </form>

      {sorted.length > 0 && (
        <section aria-labelledby="already-here" className="border-t border-dashed border-line-strong pt-5">
          <h2 id="already-here" className="mb-3 text-sm font-semibold text-ink-soft">
            ¿Ya estás en la lista? Toca tu nombre
          </h2>
          <ul className="flex flex-wrap gap-2">
            {sorted.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onPick(p.id)}
                  disabled={busy}
                  className="press inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border border-line-strong bg-paper py-1 pr-4 pl-1.5 font-semibold hover:border-primary hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-45"
                >
                  <Avatar name={p.name} size="md" />
                  <span className="truncate">{p.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
