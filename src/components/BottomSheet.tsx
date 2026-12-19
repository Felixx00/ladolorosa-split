import type { ReactNode } from 'react'
import { useEffect, useId, useRef } from 'react'

interface Props {
  open: boolean
  title: string
  subtitle?: string
  onClose: () => void
  /** Hide the "Listo" button when the content has its own way out */
  hideDone?: boolean
  children: ReactNode
}

/** Modal panel that slides up from the bottom of the screen. */
export function BottomSheet({ open, title, subtitle, onClose, hideDone = false, children }: Props) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  // Keep the latest onClose without re-running the open/close effect on every render
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    panelRef.current?.focus()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
      previous?.focus?.()
    }
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center">
      <div className="absolute inset-0 animate-fade-in bg-ink/45" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[85dvh] w-full max-w-md animate-sheet-up flex-col rounded-t-[1.75rem] bg-paper shadow-sheet outline-none"
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-line-strong" aria-hidden="true" />
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 pt-3 pb-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-xl leading-snug font-semibold tracking-tight">
              {title}
            </h2>
            {subtitle && <p className="money mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
          </div>
          {!hideDone && (
          <button
            type="button"
            onClick={onClose}
            className="press -mr-2 min-h-11 shrink-0 rounded-control bg-primary-tint px-4 font-semibold text-primary hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Listo
          </button>
          )}
        </div>
        <div className="overscroll-contain overflow-y-auto px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  )
}
