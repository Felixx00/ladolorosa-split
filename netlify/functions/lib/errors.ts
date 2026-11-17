import type { ApiError } from '../../../shared/types.ts'

/** An error that maps directly to an HTTP response with an ApiError body. */
export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

export const invalid = (message: string) => new HttpError(400, 'invalid', message)
export const notFound = (message = 'No encontrado') => new HttpError(404, 'not_found', message)
export const unauthorized = (message = 'Contraseña incorrecta o ausente') =>
  new HttpError(401, 'unauthorized', message)
export const notConfigured = (message: string) => new HttpError(503, 'not_configured', message)

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    const body: ApiError = { error: err.message, code: err.code }
    return json(body, err.status)
  }
  console.error('[api] unexpected error', err)
  const body: ApiError = { error: 'Error interno del servidor. Inténtalo de nuevo.', code: 'internal' }
  return json(body, 500)
}
