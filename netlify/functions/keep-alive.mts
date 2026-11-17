import type { Config } from '@netlify/functions'
import { getStore } from './lib/get-store.ts'

// Free Supabase projects are paused after a period of inactivity. This runs
// once a day on the published deploy and makes one trivial query.
// (Scheduled functions do not run on deploy previews; use "Run now" in the
// Netlify UI to test it.)
export default async (): Promise<Response> => {
  try {
    const store = await getStore()
    await store.ping()
    console.log('[keep-alive] database ping ok')
    return new Response('ok')
  } catch (err) {
    console.error('[keep-alive] database ping failed', err)
    return new Response('failed', { status: 500 })
  }
}

export const config: Config = {
  schedule: '@daily',
}
