import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { notConfigured, unauthorized } from './errors.ts'

export const TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000

interface TokenPayload {
  /** Token version */
  v: 1
  /** Expiry, ms since epoch */
  exp: number
}

export function getAppPassword(env: NodeJS.ProcessEnv = process.env): string {
  const pw = env.APP_PASSWORD
  if (!pw) throw notConfigured('El servidor no tiene configurada APP_PASSWORD')
  return pw
}

/** Signing key derived from the password: changing the password invalidates every token. */
function signingKey(password: string): Buffer {
  return createHmac('sha256', password).update('bill-splitter/token-signing-key/v1').digest()
}

function sign(data: string, password: string): string {
  return createHmac('sha256', signingKey(password)).update(data).digest('base64url')
}

/** Constant-time comparison of two strings of any length. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest()
  const hb = createHash('sha256').update(b, 'utf8').digest()
  return timingSafeEqual(ha, hb)
}

export function checkPassword(candidate: unknown, password: string): boolean {
  return typeof candidate === 'string' && safeEqual(candidate, password)
}

export function issueToken(password: string, now = Date.now()): string {
  const payload: TokenPayload = { v: 1, exp: now + TOKEN_TTL_MS }
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  return `${data}.${sign(data, password)}`
}

export function verifyToken(token: string, password: string, now = Date.now()): boolean {
  const parts = token.split('.')
  if (parts.length !== 2) return false
  const [data, sig] = parts
  if (!safeEqual(sig, sign(data, password))) return false
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as Partial<TokenPayload>
    return payload.v === 1 && typeof payload.exp === 'number' && payload.exp > now
  } catch {
    return false
  }
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get('authorization')
  if (!header) return null
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim())
  return m ? m[1] : null
}

/** Throws 401 unless the request carries a valid token (503 if no password is configured). */
export function requireAuth(req: Request, env: NodeJS.ProcessEnv = process.env): void {
  const password = getAppPassword(env)
  const token = bearerToken(req)
  if (!token || !verifyToken(token, password)) throw unauthorized('Falta el token o ha caducado')
}
