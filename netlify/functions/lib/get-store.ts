import { resolve } from 'node:path'
import { notConfigured } from './errors.ts'
import { LocalFileStore } from './local-file-store.ts'
import type { Store } from './store.ts'
import { SupabaseStore } from './supabase-store.ts'

/**
 * True when running on Netlify's infrastructure (not `netlify dev`).
 * At function runtime Netlify only guarantees URL, SITE_NAME and SITE_ID;
 * NETLIFY / CONTEXT are set during builds. Any of them counts.
 */
export function isOnNetlify(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NETLIFY_DEV === 'true') return false
  return Boolean(env.SITE_ID || env.NETLIFY || env.CONTEXT)
}

/** Default path of the dev database; override with BILL_SPLITTER_DATA_FILE. */
export function localDataFile(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env.BILL_SPLITTER_DATA_FILE || '.data/dev-db.json')
}

let cached: { key: string; store: Promise<Store> } | null = null

/**
 * Supabase when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set; otherwise a
 * local JSON file in development, and 503 not_configured on Netlify.
 */
export function getStore(env: NodeJS.ProcessEnv = process.env): Promise<Store> {
  const url = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  let cacheKey: string
  let make: () => Promise<Store>
  if (url && key) {
    cacheKey = `supabase:${url}:${key}`
    make = () => SupabaseStore.connect(url, key)
  } else if (isOnNetlify(env)) {
    throw notConfigured('La base de datos no está configurada (define SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY)')
  } else {
    const file = localDataFile(env)
    cacheKey = `file:${file}`
    make = async () => new LocalFileStore(file)
  }
  if (!cached || cached.key !== cacheKey) {
    const store = make()
    cached = { key: cacheKey, store }
    store.catch(() => {
      if (cached?.store === store) cached = null
    })
  }
  return cached.store
}
