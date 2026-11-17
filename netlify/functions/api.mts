import type { Config, Context } from '@netlify/functions'
import { handleRequest } from './lib/handler.ts'

// The whole JSON API. Routing lives in lib/handler.ts so it can be tested and
// mounted on the Vite dev server (see vite.config.ts).
export default async (req: Request, _context: Context): Promise<Response> => handleRequest(req)

export const config: Config = {
  path: '/api/*',
}
