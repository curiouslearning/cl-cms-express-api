# Quickstart: UI text in the language library

How to see the feature work on a local CMS (API on 5713 with its Postgres, web app on 5712, mock sign-in), after
`npm run db:migrate` (migration `0033_ui_texts`). The language `en` must exist (the seed has it).

## In the web app

1. Sign in as an editor. Open **Language library › UI text** and pick **English** in the header.
2. **Import English file**, choose the parent app's `lib/i18n/strings/en.json` (or any flat JSON of keys and
   texts). The preview lists the new strings; **Import** stores them in the file's order.
3. Pick **French**. Each English string shows beside "Not translated". **Translate** one, keeping its
   `{placeholders}`; it shows as **Draft**.
4. Open it again and **Approve**. It shows as **Approved**, with your email and the time.
5. Back in English, change that string's text and save. In French it is now **Out of date**.
6. **Audit** tab: French counts its missing, draft, out-of-date and approved strings; a count opens those strings.
7. **Download fr.json**: every English key, the French only where approved and up to date.

## Through MCP (an edit token)

1. `library_list_ui_text_to_translate { "language": "fr" }`: the missing and out-of-date strings with their English.
2. `library_upsert_assets { "language": "fr", "type": "ui_text", "items": [{ "uiKey": "…", "text": "…" }], "dryRun": true }`:
   the plan, with any conflicts. Apply it with `"dryRun": false` and `"expectedPlanHash"` set to the plan's hash.
3. The written strings are drafts. `POST /api/ui-texts/{id}/approval` with the same token is 403: a person approves
   in the web app.

## Tests

```sh
npx jest src/features/library/__tests__/library.uitexts      # API, service, repository and MCP scenarios (mocks)
npm run test:db                                               # the same on Postgres, plus the migration
```
