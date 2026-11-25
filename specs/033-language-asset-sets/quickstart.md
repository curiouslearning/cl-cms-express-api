# Quickstart: Language asset sets (API)

Local, with the standalone API on 5713 and its own Postgres (`env.README.md`, "Local Postgres"): `cp .env.example .env`,
`npm run db:migrate` (up to `0028_library_file_sizes`), `npm run db:seed`, then `npm run dev`.

1. Make a language publish an app: upload an engine ZIP and a language ZIP with its icon for the same game (the CMS's
   Upload page, or `POST /api/content-items`), so the spec 029 builder marks the app visible.
2. Sign in: `curl -c jar -H 'content-type: application/json' -d '{"role":"admin"}' http://127.0.0.1:5713/api/session`.
3. Read the set: `curl -b jar http://127.0.0.1:5713/api/languages/en/assets`. Expect `published: true`, the letters
   FTM's list matches, each with its size, the estimate, and FTM's check.
4. Publish: `curl -b jar -X POST http://127.0.0.1:5713/api/revisions`, then open
   `data/content/static/v2/languages/en.json`: `assets` follows `apps`.
5. Remove one letter's recording (`DELETE /api/graphemes/{id}/sounds/{soundId}/audio`), then repeat 3 and 4: the
   letter's size is 0, FTM's check names it, and Publish still succeeds.

Sizes exist only for files stored after migration `0028`; to give FTM English real sizes locally, load it with the FTM
loader (`npm run db:seed:ftm` with `FTM_SOURCE_DIR`).
