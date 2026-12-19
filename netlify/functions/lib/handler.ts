import type { BillState, PortionInput } from '../../../shared/types.ts'
import { checkPassword, getAppPassword, issueToken, requireAuth } from './auth.ts'
import { HttpError, errorResponse, invalid, json, notFound, unauthorized } from './errors.ts'
import { getStore } from './get-store.ts'
import { importBill } from './import.ts'
import { scanBill, validateScanInput } from './scan.ts'
import type { Store } from './store.ts'
import * as v from './validate.ts'

type Env = NodeJS.ProcessEnv
/** Hard cap on request bodies (the scan image is the big one). */
const MAX_BODY_CHARS = 6 * 1024 * 1024

interface Ctx {
  req: Request
  env: Env
  params: string[]
}
type RouteHandler = (ctx: Ctx) => Promise<Response>
interface Route {
  pattern: RegExp
  methods: Partial<Record<string, RouteHandler>>
}

const ID = '([^/]+)'
const routes: Route[] = []
function route(path: string, methods: Route['methods']) {
  routes.push({ pattern: new RegExp(`^${path.replace(/:id/g, ID)}$`), methods })
}

async function readJson(req: Request): Promise<unknown> {
  const text = await req.text()
  if (text.length > MAX_BODY_CHARS) throw new HttpError(413, 'invalid', 'La petición es demasiado grande')
  if (!text.trim()) throw invalid('El cuerpo de la petición debe ser JSON')
  try {
    return JSON.parse(text)
  } catch {
    throw invalid('El cuerpo de la petición no es un JSON válido')
  }
}

/** Path ids that are not UUIDs can never exist: answer 404 without touching the DB. */
function billId(ctx: Ctx): string {
  const id = ctx.params[0]
  if (!v.isUuid(id)) throw notFound('No encontramos la cuenta')
  return id.toLowerCase()
}

async function loadState(store: Store, id: string): Promise<BillState> {
  const state = await store.getState(id)
  if (!state) throw notFound('No encontramos la cuenta')
  return state
}

function found(state: BillState | null): BillState {
  if (!state) throw notFound('No encontramos la cuenta')
  return state
}

/** Every portion must be on an item of this bill and fit in its quantity. */
function checkPortions(state: BillState, portions: PortionInput[]): void {
  const items = new Map(state.items.map((i) => [i.id, i]))
  portions.forEach((p, i) => {
    const item = items.get(p.itemId)
    if (!item) throw invalid(`claims[${i}]: el artículo no pertenece a esta cuenta`)
    if (p.numerator > item.quantity * p.denominator) {
      const portion = p.denominator === 1 ? `${p.numerator}` : `${p.numerator}/${p.denominator}`
      throw invalid(`claims[${i}]: ${portion} es más de lo que hay de «${item.name}» (${item.quantity})`)
    }
  })
}

// ---------- Routes ----------

route('/api/auth', {
  POST: async ({ req, env }) => {
    const password = getAppPassword(env)
    const body = v.requireObject(await readJson(req))
    if (!checkPassword(body.password, password)) throw unauthorized('Contraseña incorrecta')
    return json({ token: issueToken(password) })
  },
  GET: async ({ req, env }) => {
    requireAuth(req, env)
    return json({ ok: true })
  },
})

route('/api/bills', {
  POST: async ({ req, env }) => {
    requireAuth(req, env)
    const input = v.createBillInput(await readJson(req))
    const store = await getStore(env)
    return json(await store.createBill(input), 201)
  },
})

route('/api/bills/:id', {
  GET: async (ctx) => {
    const id = billId(ctx)
    return json(await loadState(await getStore(ctx.env), id))
  },
  PATCH: async (ctx) => {
    const id = billId(ctx)
    const patch = v.updateBillInput(await readJson(ctx.req))
    const store = await getStore(ctx.env)
    return json(found(await store.updateBill(id, patch)))
  },
})

route('/api/bills/:id/items', {
  PUT: async (ctx) => {
    const id = billId(ctx)
    const body = v.requireObject(await readJson(ctx.req))
    const items = v.itemList(body.items, true)
    const store = await getStore(ctx.env)
    const state = await loadState(store, id)
    const known = new Set(state.items.map((i) => i.id))
    for (const it of items) {
      if (it.id && !known.has(it.id)) throw invalid(`El artículo ${it.id} no pertenece a esta cuenta`)
    }
    return json(found(await store.replaceItems(id, items)))
  },
})

route('/api/bills/:id/participants', {
  POST: async (ctx) => {
    const id = billId(ctx)
    const name = v.participantName(await readJson(ctx.req))
    const store = await getStore(ctx.env)
    const state = await loadState(store, id)
    const existing = state.participants.find((p) => p.name.toLowerCase() === name.toLowerCase())
    if (existing) return json(existing, 200)
    if (state.participants.length >= v.LIMITS.maxParticipants) {
      throw invalid(`Una cuenta puede tener como máximo ${v.LIMITS.maxParticipants} personas`)
    }
    const res = await store.addParticipant(id, name)
    if (!res) throw notFound('No encontramos la cuenta')
    return json(res.participant, res.created ? 201 : 200)
  },
})

route('/api/bills/:id/participants/:id', {
  DELETE: async (ctx) => {
    const id = billId(ctx)
    const participantId = ctx.params[1]
    const store = await getStore(ctx.env)
    // Unknown participant: nothing to delete, still answer with the state (idempotent).
    if (!v.isUuid(participantId)) return json(await loadState(store, id))
    return json(found(await store.removeParticipant(id, participantId.toLowerCase())))
  },
})

// A person saves their whole selection in one call: replaces all their claims.
route('/api/bills/:id/participants/:id/claims', {
  PUT: async (ctx) => {
    const id = billId(ctx)
    const rawParticipantId = ctx.params[1]
    const portions = v.saveClaimsInput(await readJson(ctx.req))
    const store = await getStore(ctx.env)
    const state = await loadState(store, id)
    const participantId = v.isUuid(rawParticipantId) ? rawParticipantId.toLowerCase() : null
    if (!participantId || !state.participants.some((p) => p.id === participantId)) {
      throw invalid('La persona no pertenece a esta cuenta')
    }
    checkPortions(state, portions)
    return json(found(await store.setParticipantClaims(id, participantId, portions)))
  },
})

// For external AI agents (see public/llms.txt): own API key, English messages.
route('/api/import', {
  POST: async ({ req, env }) => json(await importBill(req, env), 201),
})

route('/api/scan', {
  POST: async ({ req, env }) => {
    requireAuth(req, env)
    const input = validateScanInput(await readJson(req))
    return json(await scanBill(input, env))
  },
})

// ---------- Entry point ----------

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function normalizePath(pathname: string): string {
  let p = pathname.replace(/^\/\.netlify\/functions\/api(?=\/|$)/, '/api')
  if (p.length > 1) p = p.replace(/\/+$/, '')
  return p
}

/** The whole API: a Fetch-style handler, shared by Netlify and the Vite dev server. */
export async function handleRequest(req: Request, env: Env = process.env): Promise<Response> {
  try {
    const path = normalizePath(new URL(req.url).pathname)
    for (const r of routes) {
      const m = r.pattern.exec(path)
      if (!m) continue
      const fn = r.methods[req.method.toUpperCase()]
      if (!fn) {
        const res = json({ error: `Método ${req.method} no permitido`, code: 'method_not_allowed' }, 405)
        res.headers.set('Allow', Object.keys(r.methods).join(', '))
        return res
      }
      return await fn({ req, env, params: m.slice(1).map(safeDecode) })
    }
    throw notFound(`No existe la ruta ${req.method} ${path} en la API`)
  } catch (err) {
    return errorResponse(err)
  }
}
