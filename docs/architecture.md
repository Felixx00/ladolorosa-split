# Architecture

## Overview

```
Phone browser (React SPA)
        |  /api/*  (JSON, same origin)
        v
Netlify Function "api"  ->  lib/handler.ts
        |                        |                 |
        v                        v                 v
   Store interface         Gemini (photo scan)   Import (AI agents)
   |            |
Supabase     Local file
(production) (dev only)
```

- **Frontend:** Vite, React, TypeScript, Tailwind 4, react-router. Static
  files on Netlify.
- **API:** one Netlify Function. All routing and logic is a plain
  `handleRequest(req, env) -> Response`, so the Vite dev server runs the same
  code.
- **Database:** Supabase Postgres, reached only from the function with the
  service role key. Row Level Security is on with no policies, so the public
  keys can read nothing.
- **Bill reading:** Google Gemini free tier, or an external AI agent that
  reads the photo itself and posts the items.

Everything is chosen to stay on free tiers.

## Data model

Defined in `shared/types.ts`, stored by `supabase/schema.sql`.

| Entity | Fields that matter |
|---|---|
| Bill | `title`, `currency`, `extraCents` (tax, tip, service; negative for a discount) |
| Item | `name`, `quantity`, `unitPriceCents`, `position` |
| Participant | `name` (unique per bill, case-insensitive) |
| Claim | `itemId`, `participantId`, `numerator`, `denominator` |

`BillState` is a bill with all its items, participants and claims; almost every
endpoint returns it.

## Splitting model

Each person states **their own portion** of a line as a fraction of units:

- `1/1`: one whole unit. `2/1`: two beers.
- `1/4`: a plate shared between four.
- `4/3`: one whole plus a third.

One claim per (item, participant), stored in lowest terms, denominator up to 30.

Why this model: with "2x Nachos" where one plate was shared by three and the
other by four, three people say `1/3` and four say `1/4`. That adds up to 2 and
nobody has to say which plate. Nobody's amount depends on what others enter.

Portions on a line are **not forced to add up**. `computeSplit` reports each
line as `exact`, `under` (someone has not entered theirs) or `over` (someone
miscounted), and the UI shows it.

### The maths (`shared/split.ts`)

- Exact rational arithmetic with BigInt; integer cents out.
- Per line, the total assigned is `price x claimed`, rounded to the cent
  (exactly `price x quantity` when the line is exact). It is distributed among
  the claimants by largest remainder, so the parts sum exactly and nobody is
  more than one cent from their exact share.
- Extras are spread in proportion to item value, with one extra bucket for
  what is still unclaimed, again by largest remainder.
- Invariant: `assignedCents + remainingCents = billTotalCents`. When every
  line is exact, remaining is 0.
- Bad data (unknown ids, zero or negative numbers, duplicates) is ignored, not
  thrown on.

## API

All under `/api`, JSON, errors as `{ error, code }`.

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /auth` | password | Returns a token (90 days) |
| `GET /auth` | token | Checks a token |
| `POST /bills` | token | Create a bill |
| `GET /bills/:id` | link | Read the `BillState` |
| `PATCH /bills/:id` | link | Change title or extras |
| `PUT /bills/:id/items` | link | Replace the item list |
| `POST /bills/:id/participants` | link | Join (returns the existing one if the name matches) |
| `DELETE /bills/:id/participants/:pid` | link | Remove a person and their claims |
| `PUT /bills/:id/participants/:pid/claims` | link | Replace all of that person's claims in one call |
| `POST /scan` | token | Read a bill photo with Gemini |
| `POST /import` | import key | Create a bill from JSON (for AI agents) |

**Access model.** The shared password (`APP_PASSWORD`) gates only creating
bills and scanning. For everything else, the bill id (a UUID in the link) is
the access control: anyone with the link can view and edit that bill. This is
deliberate, so friends only need the link.

**Replacing items** drops claims whose portion no longer fits a lowered
quantity; the editor warns before saving.

Limits (`lib/validate.ts`): 200 items, 50 people, quantity 1 to 99, names up
to 80 characters, request body up to 6 MB.

## Storage

`lib/store.ts` defines the `Store` interface; `lib/get-store.ts` picks one:

- **`SupabaseStore`** when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set.
- **`LocalFileStore`** (`.data/dev-db.json`) in development otherwise.
- In production without Supabase the API answers 503 `not_configured`.

Saving claims in Supabase is a delete followed by a bulk insert, not a
transaction. If the insert fails the person has no claims and sees an error;
saving again fixes it.

## Frontend

| Route | Page |
|---|---|
| `/` | Home: password, recent bills |
| `/new` | New bill: scan, pick a photo, or type |
| `/b/:id` | The bill: "Lo mío" (claiming) and "Resumen" |
| `/b/:id/edit` | Edit items, title and extras |

**What a person does on "Lo mío"** (`src/bill/ClaimsTab.tsx`), one card per
bill line:

- Whole units: "Lo tomé entero", or a +/- counter when the line has several.
- Shared: "Compartido entre: 2 3 4 5 6 …" sets 1/N. If others already saved a
  fraction on the line, a shortcut for it is offered.
- Anything else: "Otra cantidad" (for example 2/3, or one whole plus a third).
- "Quitar" clears the portion. A portion can never exceed the line's quantity.
- Each card shows the others' saved portions and the line's state: "Falta ¼",
  "Completo" or "Se ha asignado de más".
- To enter portions for a friend: "Rellenar por otra persona".

"Resumen" shows each person's total and lines, what is still to cover, and a
warning block for over-assigned lines.

**Claiming is a local draft** (`src/bill/useDraft.ts`), kept in localStorage
per (bill, participant). Tapping makes no requests; "Guardar" sends everything
in one `PUT`. The bottom bar shows "Pagas X" live by running `computeSplit` on
the server state with the draft substituted in.

**Refresh policy** (`src/hooks/useBill.ts`): fetch on load, on focus or
visibility (at most once per 5 s), and after saving. Only "Resumen" has a
timer: every 20 s while visible, plus a manual "Actualizar". Server data never
overwrites an unsaved draft.

Browser storage keys: `billSplitter.token`, recent bills, "who am I" per
bill, and `billSplitter.draft.<bill>.<participant>`.

**Design system** (`src/index.css`, Tailwind `@theme`): cream page, cobalt for
primary and "mine", terracotta for unclaimed, sage for covered, red for
over-assigned. Fonts Newsreader (titles, amounts) and Figtree (UI). Each person
has a stable coloured avatar (`src/people.ts`).

## Bill scanning (`lib/scan.ts`)

- The photo is downscaled in the browser (1600 px JPEG) and sent to Gemini's
  Interactions API with a JSON schema.
- Models are tried in order (`GEMINI_MODEL` may be a comma list); busy or
  out-of-quota answers move to the next, for up to four rounds within about
  20 seconds.
- `sanitizeScan` turns the model output into items in cents. It drops
  nameless, subtotal and zero-priced lines (kitchen notes), folds negative
  lines into extras, and turns by-weight lines (`0,800 x 95,00 = 76,00`) into
  one unit at the line total.

## Import for AI agents (`lib/import.ts`)

`POST /api/import` accepts a forgiving JSON bill in currency units with its own
key (`IMPORT_API_KEY`, sent as `Authorization: Bearer`, `X-API-Key` or
`Api-Key`). It runs the same sanitizer as the scan and returns the bill URL
plus whether the items match the printed total. The agent's instructions are
`public/llms.txt`, served at `/llms.txt`.

### Instinct

The intended first user is Instinct (instinct.com), the AI agent the owner
talks to over WhatsApp. The planned flow:

1. The owner sends Instinct a photo of the bill.
2. Instinct reads the items itself and posts them to `/api/import`, following
   `/llms.txt`.
3. Instinct replies with the bill link, which the owner shares with the group.

This avoids depending on Gemini's free tier, which is often overloaded.

What is known about Instinct comes from Instinct's own answer to the owner,
not from public documentation: it needs the JSON format and the URL; it sends
a secure link to save the key in its vault, so the key never passes through
the chat; and the key is tied to the domain it was saved for. That is why
this can only be set up once the app has its final address. Whether Instinct
remembers the instructions between conversations is unknown; if not, giving
it the `/llms.txt` address again is enough.

The endpoint does not push anything to Instinct, and Gemini scanning stays in
the app as the other way in.

## Decisions and why

| Decision | Reason |
|---|---|
| Web app, no native app | No app stores; a link is enough |
| Netlify + Supabase + Gemini | All have free tiers that cover a group of friends |
| One function with an internal router | One cold start, simple deploy, same code in dev |
| Service role key on the server, no client Supabase | No access rules to get wrong; the link is the key |
| Per-person portions instead of shared slots | No coordination, no "which plate", visible gaps |
| Local draft and one save | Very few calls; works on poor restaurant signal |
| Polling instead of Supabase realtime | Simpler; no client-side database access |
| Spanish only | The users are one group of friends in Spain |
