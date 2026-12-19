// Typed client for the /api endpoints. Every function throws ApiRequestError on failure.

import type {
  ApiError,
  BillState,
  CreateBillInput,
  ItemInput,
  Participant,
  PortionInput,
  SaveClaimsInput,
  ScanInput,
  ScanResult,
  UpdateBillInput,
} from '../shared/types'

const TOKEN_KEY = 'billSplitter.token'

export class ApiRequestError extends Error {
  /** Machine-readable code from the API, or "network" / "unknown" */
  readonly code: string
  /** HTTP status, 0 for network failures */
  readonly status: number

  constructor(message: string, code: string, status: number) {
    super(message)
    this.name = 'ApiRequestError'
    this.code = code
    this.status = status
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // storage unavailable (private mode): token just won't persist
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: { auth?: boolean; token?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = opts.token ?? (opts.auth ? getToken() : null)
  if (token) headers.Authorization = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiRequestError('No se pudo conectar con el servidor', 'network', 0)
  }

  let data: unknown = null
  const text = await res.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }

  if (!res.ok) {
    const err = (data ?? {}) as Partial<ApiError>
    throw new ApiRequestError(
      err.error || `Algo ha fallado en el servidor (${res.status})`,
      err.code || (res.status === 404 ? 'not_found' : 'unknown'),
      res.status,
    )
  }
  return data as T
}

const billPath = (id: string) => `/bills/${encodeURIComponent(id)}`

export const api = {
  login: (password: string) => request<{ token: string }>('POST', '/auth', { password }),

  checkToken: (token: string) => request<{ ok: true }>('GET', '/auth', undefined, { token }),

  createBill: (input: CreateBillInput) => request<BillState>('POST', '/bills', input, { auth: true }),

  getBill: (id: string) => request<BillState>('GET', billPath(id)),

  updateBill: (id: string, input: UpdateBillInput) => request<BillState>('PATCH', billPath(id), input),

  replaceItems: (id: string, items: ItemInput[]) =>
    request<BillState>('PUT', `${billPath(id)}/items`, { items }),

  addParticipant: (id: string, name: string) =>
    request<Participant>('POST', `${billPath(id)}/participants`, { name }),

  removeParticipant: (id: string, participantId: string) =>
    request<BillState>('DELETE', `${billPath(id)}/participants/${encodeURIComponent(participantId)}`),

  /** Replaces ALL of this participant's claims in one call (empty list clears them) */
  saveClaims: (id: string, participantId: string, claims: PortionInput[]) =>
    request<BillState>('PUT', `${billPath(id)}/participants/${encodeURIComponent(participantId)}/claims`, {
      claims,
    } satisfies SaveClaimsInput),

  scan: (input: ScanInput) => request<ScanResult>('POST', '/scan', input, { auth: true }),
}
