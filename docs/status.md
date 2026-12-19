# Status and next steps

Last updated: 2026-12-19.

## Where it stands

The app is complete and works locally. It is **not online yet**: there is no
Supabase project and no Netlify site. The code is on GitHub in the private
repository `ladolorosa-split`.

| Area | State |
|---|---|
| Split maths, API, scan cleaning, import | Built, covered by 86 automated tests |
| Claiming by per-person portions, one save per person | Built, checked in the browser locally |
| Photo scan with Gemini | Works with a real key; three real bills read correctly |
| Supabase storage and `schema.sql` | Written, **never run against a real database** |
| Netlify deploy, routing, daily keep-alive | Configured, **never deployed** |
| Import from Instinct | Endpoint tested locally, **never called by Instinct** |
| Real phone (camera, share sheet, notch spacing) | **Not tested** |

## Next steps, in order

1. **Supabase.** Create the project, run `supabase/schema.sql`, put the URL and
   the secret key in `.env`, then run the whole flow locally against it. This
   is the most likely place for a first-contact bug.
2. **Netlify.** Import the GitHub repository, set the environment
   variables, deploy, and test on a phone. See the checklist in the README.
3. **Instinct.** Set `IMPORT_API_KEY` in Netlify, give Instinct the
   `/llms.txt` address, save the key in its vault for the site's domain, and
   send a bill photo.
4. **First real dinner.** Afterwards, look at Netlify's function usage and at
   what felt awkward in the claiming screen.

## Known limits

- **Gemini's free tier is often overloaded.** A scan can fail or take 20 to 30
  seconds; a slow one may exceed Netlify's function time limit. The fallbacks
  are retrying, typing the items, or the Instinct import. OpenRouter as a
  second provider was considered and postponed.
- **No rate limit on password attempts** (`POST /api/auth`).
- **Anyone with a bill link can edit that bill**, including other people's
  portions. Accepted for a group of friends.
- **Saving claims on Supabase is not a transaction** (see architecture).
- **Lowering a quantity deletes portions that no longer fit**; the person has
  to enter theirs again.
- **The "Entre N" shortcut suggests what others saved**, not what would
  complete the line.
- **Avatar colours repeat** above 16 people.
- **Fonts come from Google Fonts**; offline the app falls back to system fonts.

## Not verified by anyone

- Which header Instinct's vault sends the key in (three are accepted).
- The "leave with unsaved changes" prompts and the 20-second summary refresh,
  which were only code-reviewed.
- Netlify's current free allowance for function calls.

## Ideas, not planned

- A button to split a line equally among everyone who claimed it.
- OpenRouter as a backup for scanning.
- Supabase realtime instead of the 20-second refresh.
- An MCP server on top of the import endpoint.
