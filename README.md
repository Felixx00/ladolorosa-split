# Bill Splitter

A small free web app to split a restaurant bill between friends. One person
takes a photo of the bill (an AI reads the items) or types the items, then
shares the link. Everyone opens it, adds their name and taps what they had;
the app works out who owes what, including tax, tip and discounts.

- Frontend: Vite + React + TypeScript + Tailwind (`src/`)
- API: one Netlify Function (`netlify/functions/api.mts`, routes under `/api/*`)
- Database: Supabase Postgres (`supabase/schema.sql`)
- Bill reading: Google Gemini (free tier)

Creating bills and scanning photos need the shared app password. Anyone with a
bill's link can view and edit that bill (the link contains an unguessable id).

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
npm test        # API and split tests
npm run build   # type-check everything and build the site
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
   - optional: `GEMINI_MODEL` to use a different Gemini model

   Then **Deploys > Trigger deploy > Deploy site** so the functions pick them up.
7. **Test it.** Open your Netlify URL, log in with `APP_PASSWORD`, create a bill
   (try a photo), open the share link on your phone, add a name and claim an
   item. In Supabase, **Table Editor** should show rows in `bills`, `items`,
   `participants` and `claims`.

A scheduled function (`keep-alive`) queries the database once a day so the free
Supabase project is not paused for inactivity. You can run it by hand from
**Netlify > Logs & metrics > Functions > keep-alive > Run now**.

## Troubleshooting

- API answers `not_configured`: an environment variable is missing on Netlify
  (or you did not redeploy after adding it).
- Scanning says the quota is used up: the Gemini free tier has per-minute and
  per-day limits; wait a bit or type the items.
