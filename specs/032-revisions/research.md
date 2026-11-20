# Research: Publish v2 content and record revisions (spec 032, CLT-209)

## R0. The ticket's technical notes checked against the code (2026-11-20)

| Ticket note | Reality | Effect on the plan |
| --- | --- | --- |
| `ObjectStore` has `get` but no `exists`; add `exists(key)` (GCS `file.exists()`) on the content store | **Wrong, already done.** `ObjectStore.exists(key)` exists in `src/shared/storage/object-store.ts` and is implemented by the memory, local and GCS drivers (`gcs-object-store.ts`: `(await file(key).exists())[0]`). | No storage change. Publish calls `contentObjects.exists`. |
| Mount at `/api/revisions` next to the `publishing` mount (`src/app.ts:424`) | The mount table is now in `buildCms`; the publishing row is at about line 511 (`{ path: '/api/publishing', access: 'signed-in', … }`). | New row next to it. |
| New feature folder `src/features/revisions/` | Spec 031 (research R1, plan "Hand-offs") planned T7's code inside `src/features/v2-publish/`, with `loadV2Snapshot` in `v2-publish.snapshot.ts`. But spec 031's C-003 test forbids any `v2-publish` source from mentioning `Repository`, `Date` or `@/shared/db`, so a loader that takes repositories cannot live there. | Follow the ticket: `src/features/revisions/` owns routes, service, repository, schema, migration and the snapshot loader. `v2-publish` stays a pure function (unchanged). |
| Bucket from server config only (CLT-203) | `Repositories.contentObjects` is built in `src/server.ts` from `contentConfigOf(env).storeConfig` with `assertContentKey`; an empty memory store in tests. | Publish writes only to `repos.contentObjects`; no setting is read by the feature. |
| `jsonb` column per revision | The repository uses `json` everywhere (manifests, apps, publishing, requirements); `json` keeps key order and text, `jsonb` reorders keys. | `json` columns (R5). |
| Session-only rule as CLT-182 | `requireSession()` (tagged `sessionOnly`) before `requireRole(EDITOR_ROLES)` on a `signed-in` mount; the contract test derives route-level session access (spec 024 T001). | Same pattern. |
| Put options | `putBytes(key, bytes, contentType, { cacheControl })` exists (spec 028); GCS stores it as `cacheControl` metadata, the memory driver keeps it, the local driver ignores it. | Use as is. |
| Risk "test deploy pipeline not fully wired" | Out of date: merges to `main` deploy the API to test (CLT-224 Done). | Dropped. |
| Old publishing feature | `src/features/publishing` (spec 002 era, v1 manifests) is unrelated to v2; it stays (removed in CLT-223). | Not touched. |

Other facts used below:

- The mock fixtures' packs all predate spec 028 (`packBytes` null → problem `pack-not-ready`), so with the fixtures no
  language is publishable (spec 029 tasks note). API scenarios therefore make a language publishable with a test step
  (R10).
- Every fixture language is `active` (`en`, `es`, `fr`, `haitian-creole`, `sw`).
- `requireSession()` answers `403 FORBIDDEN` "This action requires a signed-in session"; the mock test-header identity
  counts as a session (publishing scenarios publish with it); a bearer token wins over a cookie (strategy order in
  `buildCms`, scenario in `mcp-tokens.api.feature`).
- Shared API steps already exist for: bearer tokens (`I use a bearer "<perm>" token owned by "<email>"`), sessions,
  anonymous, "the content store holds", "the stores record their writes", "the content store fails its Nth write".
- `src/shared/db/rows.ts` has the unique-violation helper used by other Postgres repositories.
- Errors: `UnprocessableEntityError(code, message, details)` (422), `CodedConflictError(code, message, details)` (409);
  503 is used for a failing content store on upload (spec 028).
- Each migration task updates the head migration lines in `src/shared/db/__tests__/rollback.db.feature` and
  `scripts.db.feature` (head today `0026_requirements`, `of 27`) — spec 029 tasks note.

## R1. Feature layout

- **Decision**: `src/features/revisions/` with `index.ts` (`revisionsModule`), `revisions.routes.ts`,
  `revisions.service.ts`, `revisions.snapshot.ts` (the loader), `revisions.repository.ts` / `.mock.ts` /
  `.postgres.ts` / `.fixtures.ts` (empty list), `revisions.schema.ts`, `revisions.validation.ts`, `revisions.types.ts`,
  `revisions.errors.ts`, and `__tests__/`. The CDN purger port is shared infrastructure: `src/shared/cdn/cdn-purger.ts`
  (`CdnPurger` + `createNoopCdnPurger()`), so CLT-216 replaces only the implementation.
- **Imports**: `@/features/v2-publish` (`generateV2Files`, `V2GenerateError`, `V2Snapshot`), `@/features/v2-format`
  (`createV2Validator`, `indexPath`, `packManifestPath`, types), `@/features/language-apps` (`loadLanguageAppsInputs`,
  `assembleLanguageApps`, `LanguageAppsDeps`), `@/features/languages` (`LanguagesRepository` type) — public
  `index.ts` only. The service itself takes ports (R4).
- **Live-version guard**: add `src/features/revisions` to `LIVE_VERSION_GUARDED_FOLDERS` (spec 029): publish must
  never pick pack versions itself. The feature names its state `state`, never `.status`.

## R2. Data model: one `revisions` table

- **Decision**: `revisions` with `number integer primary key`, `state text not null` (check `running|published|failed`),
  `started_by text not null`, `started_at timestamptz(3) not null`, `finished_at timestamptz(3)`, `files json`,
  `summary json`, `warnings json not null default '[]'`, `error json`. Partial unique index `revisions_one_running` on
  `(state) where state = 'running'`. No foreign keys, no seq (the number orders rows).
- **Rationale**: one row per attempt is enough for AC8 and the live query; files are small (KBs per language). A child
  table per file adds joins for no gain now; CLT-220 can read `files` back as they are.

## R3. Starting a publish: the number, the lock and the stale rule (AC2, AC9)

- **Decision**: `repository.start({ startedBy, startedAt, staleBefore })` does, atomically:
  1. mark every `running` row with `started_at < staleBefore` as `failed`, `finished_at = startedAt`, error
     `{ code: 'PUBLISH_TIMED_OUT', message: 'Did not finish within 10 minutes' }`;
  2. if a `running` row is left, return `{ started: false, running: { number, startedBy, startedAt } }`;
  3. else insert `{ number: max(number) + 1 (1 when empty), state: 'running', … }` and return `{ started: true, revision }`.
  Postgres: one transaction; a unique violation on the insert (either the partial index or the primary key: a
  simultaneous start) is caught, the running row is read and `started: false` is returned. Mock: the steps run
  synchronously, so they are atomic in one process.
- `staleBefore = now - 10 minutes` (`STALE_AFTER_MS = 600_000`, a constant in the service).
- **Alternatives rejected**: an advisory lock (not visible in data, not testable on the mock); `SELECT … FOR UPDATE` on
  the latest row (does not cover the empty table).

## R4. Gathering the generator's input (spec 031 hand-off)

- **Decision**: `createV2SnapshotLoader(deps)` in `revisions.snapshot.ts`, with
  `deps = { languages: Pick<LanguagesRepository, 'findAll'> } & LanguageAppsDeps`. It returns
  `({ revision, publishedAt }) => Promise<V2Snapshot>`: `languages.findAll()` and `loadLanguageAppsInputs(deps)` (one
  load for every language, no codes) in parallel, then `assembleLanguageApps(inputs, code)` per language. `src/app.ts`
  wires it with `repos.languages`, `repos.contentItems`, `repos.engines`, `repos.languageAppOverrides`; the service
  only sees the port `loadSnapshot`.
- **Consistency (spec 031 hand-off a)**: non-atomic reads. A concurrent edit may land in or out of the snapshot; the
  generator validates every file and the existence check refuses references to missing packs, so what is written is
  always valid and complete. A REPEATABLE READ unit would need read ports with transaction handles that no repository
  has today (spec 031 research). Recorded as an assumption in the spec.
- **Validator (hand-off c)**: the service factory compiles one `createV2Validator()` and passes it to every call.
- **Publish time**: the revision's `startedAt.toISOString()` (`Z` form, what the generator expects).

## R5. What the revision stores (AC8)

- `files`: `{ path: string; json: unknown }[]` in write order (language files in index order, then the index); `json`
  is `JSON.parse` of the generated text. The generator's output is compact and `JSON.stringify(JSON.parse(text))`
  returns the same text (spec 031 US3.4), and `json` keeps key order, so the exact bytes can be rebuilt (CLT-220).
  Stored as soon as the files are generated, also when the publish then fails.
- `summary`: `{ languageCount, appCount }` from the generated index (`languages.length`, sum of `appCount`).
- `warnings`: `{ code, message }[]`; today only `CDN_PURGE_FAILED`.
- `error` (failed only): `{ code, message, details? }`, the same code and details the answer carries.

## R6. The publish flow (service)

1. `start` (R3). Not started → `409 PUBLISH_RUNNING`, details `{ number, startedBy, startedAt }`, message
   "A publish started by <email> at <time> is still running".
2. `loadSnapshot` and `generateV2Files`. `V2GenerateError` → fail `V2_INVALID_FILE` (422, details `{ file, issues }`).
3. Index with no language → fail `NOTHING_TO_PUBLISH` (422).
4. Keep the generated files in memory; `finish` and `fail` write them with the outcome (one update per publish, no
   intermediate write). A failure after this step stores them too.
5. Existence check: collect `{ path, langCode, appId }` for every pack manifest (`packManifestPath(pack.id)`) and icon
   (`app.icon.path`) of every app in every language file (parsed). Check each distinct path once with
   `contentObjects.exists`, at most 8 at a time. Missing → fail `MISSING_FILES` (422, details `{ missing: [...] }`
   sorted by language code, app id, path). A storage error → fail `STORAGE_UNAVAILABLE` (503).
6. Write each language file (index order), then `index.json`: `putBytes(path, utf8Bytes, 'application/json',
   { cacheControl: 'public, max-age=60' })`, one at a time. The UTF-8 bytes are encoded once per file (hand-off d). A
   failure → stop, fail `PUBLISH_WRITE_FAILED` (503, details `{ failedPath, written: [...] }`).
7. `purger.purge([indexPath(), ...written language paths])`. A rejection → warning `CDN_PURGE_FAILED`
   ("The CDN cache could not be cleared: <message>"). Not awaited beyond its own promise; no retry.
8. `repository.finish(number, { state: 'published', finishedAt, files, summary, warnings })` → `201`.
- Any other error between 1 and 8 → the revision is failed with `INTERNAL_ERROR` (message kept server-side only) and
  the error is rethrown (500 by the error handler).
- `finish`/`fail` update by number without checking the state. A request still running after 10 minutes (already
  marked failed by the stale rule) records its real outcome when it ends. Accepted: synchronous requests of this size
  take seconds, and HTTP timeouts end requests well before 10 minutes.

## R7. Errors and status codes

| Case | Status | Code | Revision |
| --- | --- | --- | --- |
| Not signed in | 401 | `UNAUTHENTICATED` | none |
| Bearer token | 403 | `FORBIDDEN` (session message) | none |
| Contributor session | 403 | `FORBIDDEN` (role message) | none |
| Body not `{}` | 400 | `VALIDATION_ERROR` | none |
| Another publish running | 409 | `PUBLISH_RUNNING` | none |
| Generator refuses | 422 | `V2_INVALID_FILE` | failed |
| Nothing to publish | 422 | `NOTHING_TO_PUBLISH` | failed |
| Missing pack or icon | 422 | `MISSING_FILES` | failed |
| Storage error on check | 503 | `STORAGE_UNAVAILABLE` | failed |
| Write failure | 503 | `PUBLISH_WRITE_FAILED` | failed |
| Purger failure | 201 | — (warning `CDN_PURGE_FAILED`) | published |

The 503s are feature `AppError` subclasses in `revisions.errors.ts` (`ServiceUnavailableError` has a fixed code). The
details of a 422/503 include `revision` (the failed number) so the frontend can show it.

## R8. Routes and access

- Mount `{ path: '/api/revisions', access: 'signed-in', router }` next to `/api/publishing`.
- `router.post('/', sessionOnly, editorOnly, …)` with `sessionOnly = requireSession()` and
  `editorOnly = requireRole(EDITOR_ROLES)`, in that order (AC16).
- `router.get('/live', …)` with no extra guard (every role, session or bearer).
- Body: `publishRequestSchema = z.object({}).strict()` applied to `req.body ?? {}`.
- OpenAPI: `createRevision` (`security: [cookieAuth]`, `x-roles: [admin, user]`, 201/400/401/403/409/422/503) and
  `getLiveRevision` (global security, `x-roles: [admin, user, contributor]`, 200/401); schemas `Revision`,
  `RevisionSummary`, `RevisionWarning`, `LiveRevision`, `MissingFile`.

## R9. Negative contract test (AC17)

- **Decision**: refactor the security comparison in `src/shared/http/__tests__/contract.steps.ts` into a local
  function `securityMismatches(contract, mounted)` (no behaviour change), and add a scenario: "Given the contract with
  `POST /api/revisions` documented with bearer security" (a deep copy of the loaded contract whose operation security
  is `[{ bearerAuth: [] }, { cookieAuth: [] }]`), "Then the security check should report `POST /api/revisions`". A
  second example with `[{ bearerAuth: [] }]` only. The real document must still pass the existing scenario.
- **Mutation evidence (AC17 last sentence)**: a task removes `sessionOnly` from the route (and, separately, changes
  the contract entry) in the working tree only, runs the scenarios of AC15–AC17, records which fail, restores the
  code, re-runs them green, and commits the record as `specs/032-revisions/evidence/session-guard.md`. The temporary
  edits are never committed.

## R10. Test data for API scenarios

- New shared steps in `test/support/api-steps.ts` (API steps live there):
  - `Given the language "<code>" can be published with the app "<engine>"` — updates the language's live `lang` pack
    and the engine's live `engine` pack ready: it reads each row (`findById`) and stores it again with
    `repositories.contentItems.insert` (which replaces a row of the same id; `ContentItemPatch` cannot set pack fields)
    with `packBytes` set and, on the lang pack, `iconBytes` and `iconSha256`; then it puts their pack manifests and the
    icon in the content store. Works on the mock and on Postgres (repository calls only).
  - `Given the pack manifest of the "<code>" "<engine>" <kind> pack is missing from the content store` /
    `Given the icon of the "<code>" "<engine>" app is missing from the content store`.
  - `Given the CDN purger fails` / `Then the CDN purger should have been asked to clear:` (table).
  - `Given a publish started by "<email>" is running` / `Given a publish started by "<email>" 11 minutes ago is
    running` (inserted through `repositories.revisions.start` with the test clock).
  - `Then the content store should hold "<path>" typed "<type>" with Cache-Control "<value>"`,
    `Then the content store file "<path>" should have revision <n>`, `Then the content store should not hold "<path>"`.
  - `Then there should be no revision` / `Then revision <n> should be "<state>"`.
- `createTestContext` gains `cdnPurger` (a recording fake by default) and a fixed clock for revisions
  (`2026-11-20T09:30:00.000Z`); `CmsDeps` gains `cdnPurger?: CdnPurger` (default no-op) and `now?: () => Date`
  (default `() => new Date()`).

## R11. Tests per layer

- `revisions.repository.feature` (contract, mock + Postgres): first start → 1; next → max + 1 (failed rows count);
  start while running → not started with the runner; stale running row → failed and the new one starts; two starts at
  once → one started; finish / fail store every field; `findLive` = highest published, none → undefined; `files` keep
  key order.
- `revisions.service.feature` (fakes for repository, store, purger, clock, loader): the flow of R6 step by step,
  every row of R7 from 409 down, write order, headers, purge list, warning, summary, files stored on failure.
- `revisions.api.feature`: AC13's seven cases end to end, AC5, AC11, AC12, AC14–AC16.
- `contract.feature`: AC17.
