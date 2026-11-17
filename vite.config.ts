import type { IncomingMessage, ServerResponse } from 'node:http'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite'

type ApiHandler = (req: Request, env?: NodeJS.ProcessEnv) => Promise<Response>

/**
 * Dev only: serve /api/* from the same handler the Netlify function uses, so
 * `npm run dev` is a complete app without the Netlify CLI. The handler is
 * loaded through Vite's SSR loader, so edits to netlify/functions reload.
 */
function localApi(): Plugin {
  return {
    name: 'bill-splitter-local-api',
    // Not under vitest: tests pass their own env to the handler.
    apply: (_config, { command }) => command === 'serve' && !process.env.VITEST,
    config(_config, { mode }) {
      // Server-side secrets from .env / .env.local (not exposed to the browser:
      // only VITE_* variables reach client code).
      for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ''))) {
        if (process.env[key] === undefined) process.env[key] = value
      }
      if (!process.env.APP_PASSWORD) {
        process.env.APP_PASSWORD = 'dev'
        console.log('[api] APP_PASSWORD is not set: using "dev" for local development')
      }
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        const url = req.originalUrl ?? req.url ?? '/'
        if (url !== '/api' && !url.startsWith('/api/') && !url.startsWith('/api?')) return next()
        serveApi(server, req, res, url).catch((err: unknown) => {
          server.config.logger.error(`[api] ${String(err instanceof Error ? (err.stack ?? err) : err)}`)
          if (!res.headersSent) {
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
          }
          res.end(JSON.stringify({ error: 'Dev server error', code: 'internal' }))
        })
      })
    },
  }
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer))
  return Buffer.concat(chunks)
}

async function serveApi(server: ViteDevServer, req: IncomingMessage, res: ServerResponse, url: string) {
  const mod = (await server.ssrLoadModule('/netlify/functions/lib/handler.ts')) as { handleRequest: ApiHandler }

  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) value.forEach((v) => headers.append(key, v))
    else headers.set(key, value)
  }
  const method = (req.method ?? 'GET').toUpperCase()
  const body = method === 'GET' || method === 'HEAD' ? undefined : new Uint8Array(await readBody(req))
  const request = new Request(new URL(url, `http://${req.headers.host ?? 'localhost'}`), { method, headers, body })

  const response = await mod.handleRequest(request)
  res.statusCode = response.status
  response.headers.forEach((value, key) => res.setHeader(key, value))
  res.end(Buffer.from(await response.arrayBuffer()))
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), localApi()],
})
