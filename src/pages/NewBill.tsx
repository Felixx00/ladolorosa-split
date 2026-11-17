import type { ChangeEvent } from 'react'
import { useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import type { ScanResult } from '../../shared/types'
import { ApiRequestError, api, getToken, setToken } from '../api'
import type { BillEditorValues } from '../components/BillEditor'
import { BillEditor } from '../components/BillEditor'
import { AlertIcon, ArrowLeftIcon, CameraIcon, CheckIcon, ImageIcon, KeyboardIcon } from '../components/Icons'
import { btnGhost, btnSecondary, card, Spinner } from '../components/ui'
import { downscaleToJpeg } from '../image'
import { rememberBill } from '../storage'

type Mode = 'start' | 'scanning' | 'editor'

const EMPTY: BillEditorValues = { title: '', currency: 'EUR', extraCents: 0, items: [] }

export function NewBill() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('start')
  const [initial, setInitial] = useState<BillEditorValues>(EMPTY)
  const [scanTotal, setScanTotal] = useState<number | null>(null)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null)
  const [editorKey, setEditorKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)

  if (!getToken()) return <Navigate to="/" replace />

  function openEditor(values: BillEditorValues, total: number | null, msg: typeof notice) {
    setInitial(values)
    setScanTotal(total)
    setNotice(msg)
    setEditorKey((k) => k + 1)
    setMode('editor')
  }

  function lostToken() {
    setToken(null)
    navigate('/', { replace: true })
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // allow picking the same file again
    if (!file) return
    setMode('scanning')
    try {
      const { base64, mimeType } = await downscaleToJpeg(file)
      const result: ScanResult = await api.scan({ imageBase64: base64, mimeType })
      const items = result.items.map(({ name, quantity, unitPriceCents }) => ({ name, quantity, unitPriceCents }))
      const values: BillEditorValues = {
        title: result.title ?? '',
        currency: result.currency ?? 'EUR',
        extraCents: result.extraCents || 0,
        items,
      }
      openEditor(
        values,
        result.totalCents,
        items.length > 0
          ? {
              kind: 'ok',
              text:
                items.length === 1
                  ? 'Hemos encontrado 1 línea. Revísala antes de crear la cuenta.'
                  : `Hemos encontrado ${items.length} líneas. Revísalas antes de crear la cuenta.`,
            }
          : { kind: 'warn', text: 'No hemos podido leer ningún artículo en esa foto. Añádelos a mano aquí abajo.' },
      )
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return lostToken()
      const text =
        err instanceof ApiRequestError && err.code === 'not_configured'
          ? 'El escaneo no está configurado en este servidor. Añade los artículos a mano aquí abajo.'
          : err instanceof ApiRequestError && err.code === 'scan_failed'
            ? err.message
            : 'No hemos podido leer la cuenta. Añade los artículos a mano aquí abajo o prueba con otra foto.'
      openEditor(EMPTY, null, { kind: 'warn', text })
    }
  }

  async function create(values: BillEditorValues) {
    setSaving(true)
    setSaveError(null)
    try {
      const state = await api.createBill(values)
      rememberBill(state.bill.id, state.bill.title)
      navigate(`/b/${state.bill.id}`, { replace: true })
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return lostToken()
      setSaveError(
        err instanceof ApiRequestError && err.code !== 'network' && err.code !== 'unknown'
          ? err.message
          : 'No se pudo crear la cuenta. Revisa tu conexión y vuelve a intentarlo.',
      )
      setSaving(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col gap-5 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-1">
        <Link to="/" className={`${btnGhost} -ml-2 px-0`} aria-label="Volver al inicio">
          <ArrowLeftIcon />
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Nueva cuenta</h1>
      </div>

      {/* Hidden file inputs, triggered by the big buttons */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={onFile}
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onFile}
        tabIndex={-1}
        aria-hidden="true"
      />

      {mode === 'start' && (
        <div className="flex animate-rise flex-col gap-3">
          <button
            type="button"
            className="press group relative flex min-h-56 flex-col items-center justify-center gap-4 overflow-hidden rounded-card bg-primary px-6 py-8 text-center text-white shadow-raised hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={() => cameraRef.current?.click()}
          >
            <span
              className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full border-[28px] border-white/6"
              aria-hidden="true"
            />
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/14 ring-1 ring-white/25" aria-hidden="true">
              <CameraIcon className="h-8 w-8" />
            </span>
            <span>
              <span className="block font-display text-2xl font-semibold tracking-tight">Escanear la cuenta</span>
              <span className="mt-1 block text-sm text-white/85">Haz una foto y leemos cada línea por ti.</span>
            </span>
          </button>
          <button type="button" className={btnSecondary} onClick={() => galleryRef.current?.click()}>
            <ImageIcon /> Elegir una foto
          </button>
          <div className="my-1 flex items-center gap-3 text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase" aria-hidden="true">
            <span className="h-px flex-1 bg-line" />
            o
            <span className="h-px flex-1 bg-line" />
          </div>
          <button type="button" className={`${btnGhost} self-center`} onClick={() => openEditor(EMPTY, null, null)}>
            <KeyboardIcon /> Añadir artículos a mano
          </button>
        </div>
      )}

      {mode === 'scanning' && <ScanningCard />}

      {mode === 'editor' && (
        <>
          {notice && (
            <p
              className={`flex animate-rise items-start gap-2.5 rounded-control border p-3.5 text-sm font-medium ${notice.kind === 'ok' ? 'border-ok-line bg-ok-soft text-ok-ink' : 'border-due-line bg-due-soft text-due-ink'}`}
              role="status"
            >
              {notice.kind === 'ok' ? <CheckIcon className="mt-px h-5 w-5 shrink-0" /> : <AlertIcon className="mt-px h-5 w-5 shrink-0" />}
              <span>{notice.text}</span>
            </p>
          )}
          <BillEditor
            key={editorKey}
            initial={initial}
            scanTotalCents={scanTotal}
            submitLabel="Crear cuenta"
            busy={saving}
            error={saveError}
            onSubmit={create}
          />
          <button type="button" className={`${btnGhost} self-center`} onClick={() => setMode('start')} disabled={saving}>
            <CameraIcon /> Mejor escanear una foto
          </button>
        </>
      )}
    </main>
  )
}

/** Calm waiting state: a receipt being read line by line */
function ScanningCard() {
  return (
    <div className={`${card} flex animate-rise flex-col items-center gap-5 px-6 py-10 text-center`} role="status">
      <div className="relative h-24 w-20" aria-hidden="true">
        <div className="edge-bottom absolute inset-0 rounded-t-md bg-sunken">
          <div className="flex flex-col gap-2 px-3 pt-4">
            {[85, 60, 75, 50, 70].map((w, i) => (
              <span key={i} className="h-1.5 animate-shimmer rounded-full bg-line-strong" style={{ width: `${w}%`, animationDelay: `${i * 150}ms` }} />
            ))}
          </div>
        </div>
        <span className="absolute inset-x-[-6px] top-2 h-0.5 animate-scan rounded-full bg-primary shadow-[0_0_12px_2px_var(--color-primary-soft)]" />
      </div>
      <div>
        <p className="font-display text-xl font-semibold">Leyendo la cuenta…</p>
        <p className="mt-1.5 text-sm text-ink-soft">
          Puede tardar un poco, a veces hasta 30 segundos.
          <br />
          No cierres esta pantalla.
        </p>
      </div>
      <Spinner className="h-5 w-5 text-primary" />
    </div>
  )
}
