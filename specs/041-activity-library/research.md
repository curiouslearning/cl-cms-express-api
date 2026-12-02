# Research: Activity library (CLT-132)

## R1. A read model, no table

- **Decision**: build the tree on each request from existing reads; no table, no migration.
- **Rationale**: the ticket's first AC is "existing three-tier registration retained"; the code-recommendation comment
  says the backend tier model matches. Every fact the page needs (tiers, versions, sizes, uploader) is already stored.
- **Alternatives**: a materialized tree table (rejected: a second source of truth to keep in sync with uploads and
  deletes); reusing `GET /api/content-items` only in the web app (rejected: the web would rebuild the tree, the
  reservations and the per-language app and check itself, from several calls).

## R2. Activity kind from the core level

- **Decision**: `kind = hasCoreLevel ? 'book-player' : 'game'`; not stored.
- **Rationale**: the stakeholder answer makes the book player one kind of game; the only engine with a core level is
  Curious Reader, whose cores are books (`content-items.types.ts`: core = "optional mid tier (e.g. a book)").
  Not-initialized engines have no record: `game` with no books, unless a core reservation or core upload exists under
  them (then `book-player`).
- **Alternatives**: an editable kind column (rejected: a write route and a migration for a fact the data already
  gives).

## R3. Requirements summary

- **Decision**: a port `requirementsOf(scope)` wired to `requirements.get(scope)`; `NotFoundError` → `null`; the
  summary is `{ source, revision, ruleCount }`.
- **Rationale**: `get` answers the active version or the built-in draft and throws `NotFoundError` when neither
  exists; the page only needs to say which list is in force and link to the Requirements page.

## R4. The library check of one lang tier

- **Decision**: add `checkOne(app, langCode)` to the language-assets service: open the language's library once, run
  CLT-129's check for the app's scope, shape it with `crossCheck` (an `AppError` becomes `check-failed`). The
  activity library calls it through a port, whatever the app's state.
- **Rationale**: the shape and the error rule stay CLT-130's (one place); the asset set's own behaviour is unchanged
  (it still checks visible apps only).
- **Alternatives**: calling `GET /api/languages/{code}/assets` and picking the app (rejected: it skips hidden apps and
  reads the whole set); calling requirements directly (rejected: duplicates the shaping).

## R5. The language app

- **Decision**: port `appOf(langCode, appKey)` wired to `languageApps.build(code)` and a find by `appKey`.
- **Rationale**: the spec 029 builder is what Publish and the Apps tab use; its entry carries the state, title,
  chosen packs and problems.

## R6. Language known or not

- **Decision**: port `language(code)` → display name or `undefined` (languages repository). Unknown → `library: null`
  (and the language's display name null); `app` still comes from the builder, which works from content items.
- **Rationale**: the check needs the language (`requirements.check` throws for an unknown language); answering null
  says "no library" plainly instead of `check-failed`.

## R7. Order

- **Decision**: the shared root collation (`compareText`, `src/shared/data/collation.ts`) on titles/display names,
  as the language library and the app lists sort (review T009), ties by slug/code; versions newest first by `version`
  (descending), which is upload order within a slot.
- **Rationale**: one text order across the API. Found while testing T009: `compareText`'s `Intl.Collator('und')`
  resolves to the host's ICU locale (e.g. `lt-LT` under `LC_ALL=lt_LT.UTF-8`), so it is not yet host-independent;
  that shared fix is a follow-up outside this feature.

## R8. Parameters

- **Decision**: reuse the engines feature's slug rule for `engine` and `book`, and the languages feature's
  `languageCodeParamsSchema` rule for `code` (trimmed, lower-cased). Check what each feature's `index.ts` exports; if a
  schema is not exported, define the same rule locally with a comment naming its source.

## R9. Access

- **Decision**: mount at `/api/activity-library` with access `signed-in`, no `requireRole`; GET only. OpenAPI
  `security` = the signed-in schemes, no `x-roles`.
- **Rationale**: "Everyone can see -- but not everyone can change"; the writes the page links to are existing
  editor-only routes (and upload, open to all, D1).
