<div align="center">

<img src="docs/images/logo.svg" width="88" alt="La Dolorosa logo" />

# La Dolorosa

A free, mobile-first web app to split a restaurant bill between friends.
Snap the bill, share a link, and everyone marks what they had.

![React](https://img.shields.io/badge/React_19-20232a?logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_4-0f172a?logo=tailwindcss&logoColor=38bdf8)
![Netlify](https://img.shields.io/badge/Netlify_Functions-014847?logo=netlify&logoColor=32e6e2)
![Supabase](https://img.shields.io/badge/Supabase-1c1c1c?logo=supabase&logoColor=3ecf8e)
![Tests](https://img.shields.io/badge/tests-86_passing-3e7a4f)
![License](https://img.shields.io/badge/license-MIT-2d47b8)

<br />

<img src="docs/images/home.jpg" width="250" alt="Home screen" />
&nbsp;&nbsp;
<img src="docs/images/claim.jpg" width="250" alt="Marking your own portion of each dish" />
&nbsp;&nbsp;
<img src="docs/images/summary.jpg" width="250" alt="Summary of who pays what" />

</div>

<br />

> *"La dolorosa"* is Spanish slang for the bill. This app is what you open when
> it lands on the table of ten people and nobody wants to do the maths.

## How it works

| | Step | What happens |
|:-:|---|---|
| 1 | **Scan** | One person takes a photo of the bill. An AI reads the items, quantities and prices. Everything stays editable. |
| 2 | **Share** | They send the link to the group. No accounts, no app to install. |
| 3 | **Pick** | Each person enters their name and marks only what *they* had: a whole dish, two beers, or a quarter of a shared plate. |
| 4 | **Settle** | The summary shows what everyone owes, to the cent, and what is still unclaimed. |

## Why it is different

**Each person states their own portion.** Most split apps make the group agree
on who shared what. Here you only say what you consumed:

- A plate shared between four? Tap **Compartido entre 4**. Your part is ¼.
- Two plates of nachos, one shared by three and the other by four? Three people
  say ⅓, four say ¼. It adds up to 2, and nobody had to say *which* plate.
- Had two of the six beers? Tap **+** twice.

Nobody's amount depends on what the others type, and a missing person is
visible instead of silently paid for by the rest: the line shows **Falta ¼**.

## Features

- **Photo scan** of the bill with Google Gemini, tolerant of crumpled receipts,
  kitchen notes, discounts and items sold by weight.
- **Fractions done right.** Exact arithmetic, so thirds and quarters always add
  up to the bill total.
- **Tax, tip and discounts** are spread in proportion to what each person had.
- **Works on bad restaurant signal.** Your selection lives on your phone and is
  sent in a single request when you tap *Guardar*.
- **Clear states** for every line: complete, still short, or over-assigned
  when someone miscounted.
- **Fill in for a friend** who has no battery left.
- **Create bills from WhatsApp** through an AI agent that reads the photo and
  calls the import endpoint.
- **Runs entirely on free tiers.**

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4 |
| API | One Netlify Function with an internal router |
| Database | Supabase Postgres, reached only from the server |
| Bill reading | Google Gemini (free tier), or an external AI agent |
| Tests | Vitest: 86 tests on the split maths, API, scan and import |

```mermaid
flowchart LR
    A[Phone browser<br/>React app] -->|/api| B[Netlify Function]
    B --> C[(Supabase<br/>Postgres)]
    B --> D[Gemini<br/>photo scan]
    E[AI agent<br/>on WhatsApp] -->|POST /api/import| B
```

More in [docs/architecture.md](docs/architecture.md).

## Run it locally

No accounts needed.

```bash
npm install
npm run dev
```

Open the printed URL and use the password `dev`. Without any keys the app
stores data in a local file and photo scanning is off (type the items instead).
To try scanning, copy `.env.example` to `.env` and fill in `GEMINI_API_KEY`.

```bash
npm test        # split maths, API, scan and import tests
npm run build   # type-check everything and build the site
npm run lint    # oxlint
```

## Put it online

<details>
<summary><b>Deployment checklist</b> (Supabase + Netlify, all free)</summary>

<br />

1. **Create the database.** Sign up at [supabase.com](https://supabase.com),
   create a new project (free plan, a region near you, save the database
   password somewhere). When it is ready, open **SQL Editor > New query**,
   paste the whole content of `supabase/schema.sql` and click **Run**. It
   should say "Success. No rows returned".
2. **Copy the Supabase keys.** In **Project Settings > API** (or **Data API**
   and **API Keys**) copy the **Project URL** (`https://xxxx.supabase.co`) and
   the **service_role** secret key (it may be called the "secret" key). Keep
   it private: never put it in frontend code.
3. **Get a Gemini API key.** Go to [Google AI Studio](https://aistudio.google.com),
   sign in and click **Get API key > Create API key**. The free tier is enough
   for a group of friends.
4. **Deploy on Netlify.** Sign up at [netlify.com](https://www.netlify.com),
   **Add new project > Import an existing project**, pick this repository. The
   build settings come from `netlify.toml`, so just click **Deploy**.
5. **Set the environment variables** in **Site configuration > Environment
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
6. **Test it.** Open your Netlify URL, log in with `APP_PASSWORD`, create a
   bill (try a photo), open the share link on your phone, add a name, mark
   what you had and save. In Supabase, **Table Editor** should show rows in
   `bills`, `items`, `participants` and `claims`.

A scheduled function (`keep-alive`) queries the database once a day so the free
Supabase project is not paused for inactivity. You can run it by hand from
**Netlify > Logs & metrics > Functions > keep-alive > Run now**.

</details>

<details>
<summary><b>Create bills from an AI agent</b> (for example Instinct over WhatsApp)</summary>

<br />

An AI agent can read a bill photo itself and create the bill with
`POST /api/import`. Its instructions are in [public/llms.txt](public/llms.txt),
served at `https://<your-site>/llms.txt`.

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

</details>

<details>
<summary><b>Troubleshooting</b></summary>

<br />

- API answers `not_configured`: an environment variable is missing on Netlify
  (or you did not redeploy after adding it).
- Scanning says the quota is used up: the Gemini free tier has per-minute and
  per-day limits; wait a bit or type the items.
- Scanning says the AI service is overloaded: the free Gemini models are busy.
  Try again; it usually works on the second or third attempt.
- A person's portion disappeared: someone edited the bill and lowered that
  line's quantity below what they had saved. They need to enter it again.

</details>

## Access model

Creating bills and scanning photos need the shared app password. Anyone with a
bill's link can view and edit that bill; the link contains an unguessable id.
That is deliberate: friends only need the link.

## Documentation

| Document | What it covers |
|---|---|
| [docs/architecture.md](docs/architecture.md) | How the app works, the splitting model, the API, and why it is built this way |
| [docs/status.md](docs/status.md) | What is verified, what is not, and the next steps |
| [CLAUDE.md](CLAUDE.md) | Commands, layout and rules for working on the code with Claude |
| [public/llms.txt](public/llms.txt) | Instructions for an AI agent that creates bills through the import endpoint |

## License

[MIT](LICENSE)

## Status

The app is complete and runs locally. It has not been deployed yet; see
[docs/status.md](docs/status.md) for what is and is not verified.
