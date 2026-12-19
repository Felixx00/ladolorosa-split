# Bill Splitter

A small free web app to split a restaurant bill between friends. One person
takes a photo of the bill (an AI reads the items) or types the items, then
shares the link. Everyone opens it, adds their name and marks what they had
(a whole item, or their part of a shared one, like 1/4 of a plate) and saves
it in one go; the app works out who owes what, including tax, tip and
discounts.

- Frontend: Vite + React + TypeScript + Tailwind (`src/`)
- API: one Netlify Function (`netlify/functions/api.mts`, routes under `/api/*`)
- Database: Supabase Postgres (`supabase/schema.sql`)
- Bill reading: Google Gemini (free tier)

Creating bills and scanning photos need the shared app password. Anyone with a
bill's link can view and edit that bill (the link contains an unguessable id).

## Documentation

- [docs/architecture.md](docs/architecture.md): how the app works, the
  splitting model, the API and why it is built this way.
- [docs/status.md](docs/status.md): what is verified, what is not, and the
  next steps.
- [CLAUDE.md](CLAUDE.md): commands, layout and rules for working on the code
  with Claude.
- [public/llms.txt](public/llms.txt): instructions for an AI agent that
  creates bills through the import endpoint.

## Run locally (no accounts needed)

```bash
npm install
npm run dev
```

Open the printed URL and use the password `dev`. Without any keys the API
stores data in `.data/dev-db.json` and photo scanning answers "not configured"
(enter items by hand). To try scanning locally, copy `.env.example` to `.env`
and fill in `GEMINI_API_KEY`. Fill in the Supabase variables too to use the
real database.

```bash
npm test        # split maths, API, scan and import tests
npm run build   # type-check everything and build the site
npm run lint    # oxlint
```

## Put it online: checklist

1. **Create the database.** Sign up at [supabase.com](https://supabase.com),
   create a new project (free plan, any region near you, save the database
   password somewhere). When it is ready, open **SQL Editor > New query**,
   paste the whole content of `supabase/schema.sql` and click **Run**. It
   should say "Success. No rows returned".
2. **Copy the Supabase keys.** In **Project Settings > API** (or **Data API**
   and **API Keys**) copy the **Project URL** (`https://xxxx.supabase.co`) and
   the **service_role** secret key (it may be called the "secret" key). Keep the
   service role key private: never put it in frontend code.
3. **Get a Gemini API key.** Go to [Google AI Studio](https://aistudio.google.com),
   sign in with a Google account and click **Get API key > Create API key**. The
   free tier is enough for a group of friends.
4. **Push the code to GitHub** (or GitLab / Bitbucket).
5. **Deploy on Netlify.** Sign up at [netlify.com](https://www.netlify.com),
   **Add new project > Import an existing project**, pick the repository. The
   build settings come from `netlify.toml`, so just click **Deploy**.
6. **Set the environment variables** in **Site configuration > Environment
   variables** (scope must include **Functions**):
   - `SUPABASE_URL`: from step 2
   - `SUPABASE_SERVICE_ROLE_KEY`: from step 2
   - `GEMINI_API_KEY`: from step 3
   - `APP_PASSWORD`: a password you share with your friends (changing it later
     logs everyone out)
   - optional: `IMPORT_API_KEY` to let an AI agent create bills (see below)
   - optional: `GEMINI_MODEL` to use different Gemini models (comma-separated,
     tried in order)

   Then **Deploys > Trigger deploy > Deploy site** so the functions pick them up.
7. **Test it.** Open your Netlify URL, log in with `APP_PASSWORD`, create a bill
   (try a photo), open the share link on your phone, add a name, mark what you
   had and save. In Supabase, **Table Editor** should show rows in `bills`, `items`,
   `participants` and `claims`.

A scheduled function (`keep-alive`) queries the database once a day so the free
Supabase project is not paused for inactivity. You can run it by hand from
**Netlify > Logs & metrics > Functions > keep-alive > Run now**.

## Create bills from an AI agent (Instinct)

An AI agent (for example Instinct over WhatsApp) can read a bill photo itself
and create the bill with `POST /api/import`. Instructions for the agent are in
`public/llms.txt`, served at `https://<your-site>/llms.txt`.

1. Generate a key:
   `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`
2. In Netlify, add the environment variable `IMPORT_API_KEY` with that key
   (scope **Functions**) and redeploy. Without it the endpoint answers
   `not_configured`. It is separate from `APP_PASSWORD`.
3. Give the agent the URL `https://<your-site>/llms.txt` and ask it to follow it.
4. Save the key in the agent's vault for your site's domain (never paste it in
   the chat). The agent sends it as `Authorization: Bearer <key>`,
   `X-API-Key: <key>` or `Api-Key: <key>`.
5. Test it with the curl example at the end of `llms.txt` (replace the domain
   and `YOUR_API_KEY`). The answer contains the `url` of the new bill.

## Troubleshooting

- API answers `not_configured`: an environment variable is missing on Netlify
  (or you did not redeploy after adding it).
- Scanning says the quota is used up: the Gemini free tier has per-minute and
  per-day limits; wait a bit or type the items.
- Scanning says the AI service is overloaded: the free Gemini models are busy.
  Try again; it usually works on the second or third attempt.
- A person's portion disappeared: someone edited the bill and lowered that
  line's quantity below what they had saved. They need to enter it again.
