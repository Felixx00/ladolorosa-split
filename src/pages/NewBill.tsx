import type { ChangeEvent } from 'react'
import { useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import type { ScanResult } from '../../shared/types'
import { ApiRequestError, api, getToken, setToken } from '../api'
import type { BillEditorValues } from '../components/BillEditor'
import { BillEditor } from '../components/BillEditor'
import { ArrowLeftIcon, CameraIcon, ImageIcon } from '../components/Icons'
import { btnGhost, btnPrimary, btnSecondary, Spinner } from '../components/ui'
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
          ? { kind: 'ok', text: `Found ${items.length} ${items.length === 1 ? 'line' : 'lines'}. Check them before creating the bill.` }
          : { kind: 'warn', text: 'No items could be read from that photo. Enter them by hand below.' },
      )
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return lostToken()
      const text =
        err instanceof ApiRequestError && err.code === 'not_configured'
          ? 'Scanning isn’t set up on this server. Enter the items by hand below.'
          : err instanceof ApiRequestError && err.code === 'scan_failed'
            ? err.message
            : 'Couldn’t read the bill. Enter the items by hand below, or try another photo.'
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
          : 'Couldn’t create the bill. Check your connection and try again.',
      )
      setSaving(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col gap-5 px-4 pt-4 pb-10">
      <div className="flex items-center gap-1">
        <Link to="/" className={`${btnGhost} -ml-3`} aria-label="Back home">
          <ArrowLeftIcon />
        </Link>
        <h1 className="text-xl font-bold">New bill</h1>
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
        <div className="flex flex-col gap-3">
          <button type="button" className={`${btnPrimary} min-h-28 flex-col text-lg`} onClick={() => cameraRef.current?.click()}>
            <CameraIcon className="h-8 w-8" />
            Scan the bill
          </button>
          <button type="button" className={btnSecondary} onClick={() => galleryRef.current?.click()}>
            <ImageIcon /> Choose a photo
          </button>
          <button
            type="button"
            className={`${btnGhost} self-center`}
            onClick={() => openEditor(EMPTY, null, null)}
          >
            Enter items by hand
          </button>
        </div>
      )}

      {mode === 'scanning' && (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-white p-8 text-center shadow-sm" role="status">
          <Spinner className="h-10 w-10 text-emerald-600" />
          <p className="text-lg font-semibold">Reading the bill…</p>
          <p className="text-sm text-slate-500">This can take about 10 seconds.</p>
        </div>
      )}

      {mode === 'editor' && (
        <>
          {notice && (
            <p
              className={`rounded-xl p-3 text-sm ${notice.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}
              role="status"
            >
              {notice.text}
            </p>
          )}
          <BillEditor
            key={editorKey}
            initial={initial}
            scanTotalCents={scanTotal}
            submitLabel="Create bill"
            busy={saving}
            error={saveError}
            onSubmit={create}
          />
          <button type="button" className={`${btnGhost} self-center`} onClick={() => setMode('start')} disabled={saving}>
            Scan a photo instead
          </button>
        </>
      )}
    </main>
  )
}
