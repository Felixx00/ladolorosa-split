# Bill Splitter

Free, mobile-first web app for friends to split a restaurant bill. One person
creates the bill (photo scan, by hand, or through an AI agent), shares the
link, and each person states the portion they consumed of each line. Built for
groups of 5 to 15, in Spanish, on free tiers only.

More detail: [docs/architecture.md](docs/architecture.md) (how it works and
why), [docs/status.md](docs/status.md) (what is verified, what is next),
[README.md](README.md) (setup and deploy checklist for the owner).

## Commands

```bash
npm run dev      # Vite + the API on the same port; password "dev", data in .data/dev-db.json
npm test         # vitest: split maths, API, scan, import
npm run build    # tsc -b (app + functions + shared) then vite build
npm run lint     # oxlint
```

Run all three checks (test, build, lint) before calling a change done. For UI
changes also walk the flow in the browser at 375x812.

## Layout

| Path | What lives there |
|---|---|
| `shared/types.ts` | The contract between frontend and backend. Change it first. |
| `shared/split.ts` | `computeSplit(state)`: who pays what. Pure, exact, heavily tested. |
| `netlify/functions/api.mts` | Netlify entry; all logic is in `lib/handler.ts` |
| `netlify/functions/lib/` | Routes, validation, auth, stores, scan, import |
| `netlify/functions/keep-alive.mts` | Daily ping so the free Supabase project is not paused |
| `supabase/schema.sql` | Database schema, runnable in one go on a fresh project |
| `src/` | React app: `pages/`, `bill/` (claiming and summary), `components/` |
| `public/llms.txt` | Instructions an external AI agent reads to use `POST /api/import` |

## Rules that are easy to break

- **Money is integer cents everywhere.** Portions are integer
  numerator/denominator pairs. No floats for either; use `src/fraction.ts` in
  the UI and BigInt rationals in `shared/split.ts`.
- **Sums must be exact.** Rounding uses largest-remainder apportionment so
  people's amounts add up to the line and to the bill, to the cent.
- **A claim is one person's own portion** of a line (`1/4` of a plate, `2/1`
  beers). One claim per (item, participant). Lines may be under- or
  over-claimed; that is shown to users, never "fixed" silently.
- **Few API calls is a requirement**, not a nicety (free tiers). Claiming is a
  local draft saved with one `PUT`. Do not add per-tap requests or fast polling.
- **The Supabase service role key is server-only.** Nothing under `src/` may
  import Supabase or read secrets. The frontend only talks to `/api/*`.
- **UI text is Spanish (Spain, informal "tú")**, including server error
  messages shown to users. Money as `12,50 €`. The product name stays
  "Bill Splitter". `/api/import` messages are English (read by agents).
- **Same handler in dev and prod.** `vite.config.ts` mounts
  `handleRequest` on `/api/*`; do not add dev-only API behaviour.

## Secrets and data

- Never read, print or commit `.env`. To check a key is set, check its length.
- Environment variables are listed in `.env.example`.
- Do not use "Escanear la cuenta" or call `/api/scan` in tests or browser
  checks unless the task is about scanning: the Gemini free quota is small.
- `test_images/` holds the owner's real bill photos; it is git-ignored.

## TypeScript

`verbatimModuleSyntax` (use `import type`), `erasableSyntaxOnly` (no enums or
parameter properties), `noUnusedLocals`/`noUnusedParameters`. Server and shared
files import with the `.ts` extension.

## Working here

- Commit only when the owner asks. Work directly on `main`; there is no remote yet.
- Start the dev server through `.claude/launch.json` (port 5173), not by hand
  in a shell that will be left running.
- On Windows, Vite sometimes serves a stale module after quick edits: re-save
  the file and reload.
- For throwaway test data, set `BILL_SPLITTER_DATA_FILE` to a temp file so
  `.data/dev-db.json` stays clean.
- Keep [docs/status.md](docs/status.md) current when something gets verified,
  deployed or decided.
