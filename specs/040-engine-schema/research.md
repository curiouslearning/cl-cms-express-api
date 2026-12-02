# Research: One gameplay data schema per engine

## R1. Link the app to the engine, or move schemas under engines?

- **Decision**: a nullable, unique `apps.engine_slug`.
- **Rationale**: schema versions, activations, content versions, references and public document URLs are keyed by app
  id and used by the web app, the games and the MCP tools. A link adds the engine-level model without moving any of it
  (expand/contract; the previous image ignores the column). One-to-one gives exactly "one schema per engine".
- **Alternatives**: `engine_slug` on `app_schema_versions` (a schema per engine with versions moved): breaks every
  `/api/apps/{id}/schema…` client and the previous image. A separate `engine_schema_links` table: same semantics, one
  more table and repository for no gain.

## R2. Uniqueness: database constraint, checked atomically

- **Decision**: a unique constraint `apps_engine_slug_unique` (Postgres treats NULLs as distinct, so any number of apps
  can be unlinked). The service checks first (for a clear 409 with the other app's name and to refuse before a
  deprecated schema import); the repository maps a violation of that constraint to `engine-taken`, so a race still
  gets 409. The mock checks in the same synchronous step as its write.
- **Distinguishing constraints**: `apps` already maps any unique violation to `taken` (the name). A new shared helper
  `uniqueViolationConstraint(error)` returns the violated constraint's name (pg's `constraint` field, following
  `cause`), so the repository returns `engine-taken` for `apps_engine_slug_unique` and `taken` otherwise.

## R3. Which engines can be linked

- **Decision**: initialized engines (`engines` rows, `findBySlug`), through the same `engineExists` port shape that
  `src/app.ts` already builds for requirements. A reserved-only slug is unknown.
- **Unknown engine**: 400 `VALIDATION_ERROR` at `engineSlug`, like an unknown language on a content (`langCode`).

## R4. The engine read

- **Decision**: `GET /api/engines/{slug}/schema` in the engines router; the service checks the engine (404 as
  `GET /api/engines/{slug}`) and asks the port `gameplaySchemaOf(slug)`, which the apps module answers with
  `{ app, schema } | null`. The apps module is built after the engines module in `buildCms`, so the port is a deferred
  call (the pattern phonics already uses for `apps.references`).
- **No linked app / no version**: 200 with nulls; "not registered yet" is a state the Game library shows, not an error.
- **Shape**: `schema` is exactly the `SchemaVersion` of `GET /api/apps/{id}/schema`; `app` is a small summary
  (`id`, `name`, `schemaStatus`, `schemaRevision`, `latestSchemaRevision`) so clients can link to the app.

## R5. Fixtures

- **Decision**: the fixtures stay unlinked. A linked seed app would trip the down's guard, so every seeded-database
  rollback scenario (spec 016) would need `--allow-data-loss`; and a seed must not pretend production is linked. The
  scenarios link the FTM app to `ftm` themselves.

## R6. What stays out (spec follow-ups)

- AI pre-fill (FU-1), new reference kinds (FU-2), schema on upload (FU-3), contract step (FU-4); requirements stay
  separate (spec 030 unchanged).
