import { colorFor, initialsOf } from '../people'

type Size = 'xs' | 'sm' | 'md'

const SIZES: Record<Size, string> = {
  xs: 'h-5 w-5 text-[0.5625rem]',
  sm: 'h-6 w-6 text-[0.625rem]',
  md: 'h-8 w-8 text-xs',
}

/** Round initials badge in the person's stable colour. "You" gets a cobalt ring. */
export function Avatar({ name, isMe = false, size = 'sm', className = '' }: { name: string; isMe?: boolean; size?: Size; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold tracking-tight text-white ring-2 select-none ${SIZES[size]} ${isMe ? 'ring-primary' : 'ring-paper'} ${className}`}
      style={{ backgroundColor: colorFor(name) }}
      aria-hidden="true"
    >
      {initialsOf(name)}
    </span>
  )
}

export interface AvatarPerson {
  id: string
  name: string
}

/** Overlapping avatars: "you" first, then the rest; collapses to "+N" beyond `max`. */
export function AvatarStack({ people, me, max = 4, size = 'sm' }: { people: AvatarPerson[]; me: string | null; max?: number; size?: Size }) {
  const sorted = [...people].sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : 0))
  const shown = sorted.length > max ? sorted.slice(0, max - 1) : sorted
  const rest = sorted.length - shown.length
  return (
    <span className="inline-flex shrink-0 items-center -space-x-1.5" aria-hidden="true">
      {shown.map((p) => (
        <Avatar key={p.id} name={p.name} isMe={p.id === me} size={size} />
      ))}
      {rest > 0 && (
        <span
          className={`money inline-flex items-center justify-center rounded-full bg-sunken font-semibold text-ink-soft ring-2 ring-paper ${SIZES[size]} w-auto min-w-6 px-1`}
        >
          +{rest}
        </span>
      )}
    </span>
  )
}
