# Quickstart: trying #73

On a local CMS: the API (port 5713) runs this branch on the dev database, and the web app serves
http://localhost:5712. Sign in as an admin. Piece 2's `try-it.md` (Bernhard's notes) gives the exact steps.

## A key without a trailing "-" (after T003)

In English's library, add the sentence:

> The quick brown fox jumps over the lazy dog near the garden today

Its slug's 60th character is the `-` after "garden" (worked out by hand; T003's scenario checks it against the code).

| | Key |
|---|---|
| Before | `en.sentence.the-quick-brown-fox-jumps-over-the-lazy-dog-near-the-garden-` |
| After | `en.sentence.the-quick-brown-fox-jumps-over-the-lazy-dog-near-the-garden` |

The key shows on the asset's page (`AssetDetail`). Adding it writes to the shared dev database: ask first; delete it
after.

## The language default (after T001)

Needs the dev database (`cl-cms-dev-pg`, port 5715) at `0035`: Bernhard's yes; #71's session shares it. Then the
column's default reads, in `psql`:

```sql
select column_default from information_schema.columns where table_name = 'languages' and column_name = 'status';
```

Before: `'active'::character varying`; after: `'draft'::character varying`. Creating a language in the app still gives
"In setup" (draft), as before. `db rollback` to `0034` sets `'active'` back.

## The rest (scenarios)

| What | Where it shows | Before → after |
|---|---|---|
| Fetch time (T002) | `apps.service.feature`, `apps.api.feature` | import then save: `null` → the save's time; activating a fetched version: unchanged → its save time |
| Sign-in (T004) | `session.firebase.api.feature` | Firebase 200 → 201 with `Location: /api/me`; signing in on 5712 (mock) works as before |
| ZIP check (T005) | `zip-reader.service.feature` | reads `/proc/self/fd` → watches the reader's open and close |
| Names (T006) | both test runs | same suite and test counts; 33 files renamed |

In the gate container (`env.README.md`, "Local Postgres"):

```bash
npm test -- src/features/apps src/features/library src/features/session src/shared/zip
npm run test:db -- src/features/languages src/shared/db/__tests__/rollback src/shared/db/__tests__/scripts
```
