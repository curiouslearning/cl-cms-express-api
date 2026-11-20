# Research: Publish v2 content and record revisions (spec 032, CLT-209)

TL, PM/analyst and architect review applied 2026-11-20 (fence, guard list, Postgres race, partial-write wording,
bucket per revision, deps shape, shutdown, builder `buildAll`, heads, running status, error details).

## R0. The ticket's technical notes checked against the code (2026-11-20)

| Ticket note | Reality | Effect on the plan |
| --- | --- | --- |
| `ObjectStore` has `get` but no `exists`; add `exists(key)` (GCS `file.exists()`) on the content store | **Wrong, already done.** `ObjectStore.exists(key)` exists in `src/shared/storage/object-store.ts` and is implemented by the memory, local and GCS drivers (`gcs-object-store.ts`: `(await file(key).exists())[0]`). | No storage change. Publish calls `contentObjects.exists`. |
| Mount at `/api/revisions` next to the `publishing` mount (`src/app.ts:424`) | The mount table is now in `buildCms`; the publishing row is at about line 511 (`{ path: '/api/publishing', access: 'signed-in', … }`). | New row next to it. |
| New feature folder `src/features/revisions/` | Spec 031 (research R1, plan "Hand-offs") planned T7's code inside `src/features/v2-publish/`, with `loadV2Snapshot` in `v2-publish.snapshot.ts`. But spec 031's C-003 test forbids any `v2-publish` source from mentioning `Repository`, `Date` or `@/shared/db`, so a loader that takes repositories cannot live there. | Follow the ticket: `src/features/revisions/` owns routes, service, repository, schema, migration and the snapshot loader. `v2-publish` stays a pure function; only its stale header comment (`index.ts:2`) is corrected. |
| Bucket from server config only (CLT-203) | `Repositories.contentObjects` is built in `src/server.ts` from `contentConfigOf(env).storeConfig` with `assertContentKey`; an empty memory store in tests. | Publish writes only to `repos.contentObjects`; the bucket's name is passed to the feature only to record it (R12). |
| `jsonb` column per revision | The repository uses `json` everywhere (manifests, apps, publishing, requirements); `json` keeps key order and text, `jsonb` reorders keys. | `json` columns (R5). |
| Session-only rule as CLT-182 | `requireSession()` (tagged `sessionOnly`) before `requireRole(EDITOR_ROLES)` on a `signed-in` mount; the contract test derives route-level session access (spec 024 T001). | Same pattern. |
| Put options | `putBytes(key, bytes, contentType, { cacheControl })` exists (spec 028); GCS stores it as `cacheControl` metadata, the memory driver keeps it, the local driver ignores it. | Use as is. |
| Risk "test deploy pipeline not fully wired" | Out of date: merges to `main` deploy the API to test (CLT-224 Done). | Dropped. |
| Old publishing feature | `src/features/publishing` (spec 002 era, v1 manifests) is unrelated to v2; it stays (removed in CLT-223). | Not touched. |

Other facts used below:

- The mock fixtures' packs all predate spec 028 (`packBytes` null → problem `pack-not-ready`), so with the fixtures no
  language is publishable (spec 029 tasks note). API scenarios that publish make a language publishable with a test
  step (R10).
- Every fixture language is `active` (`en`, `es`, `fr`, `haitian-creole`, `sw`).
- `requireSession()` answers `403 FORBIDDEN` "This action requires a signed-in session"; the mock test-header identity
  counts as a session (publishing scenarios publish with it); a bearer token wins over a cookie (strategy order in
  `buildCms`, scenario in `mcp-tokens.api.feature`). Anonymous is `401 UNAUTHENTICATED`.
- Shared API steps already exist for: bearer tokens (`I use a bearer "<upload|edit>" token owned by "<email>"`),
  sessions, anonymous, "the content store holds", "the stores record their writes", "the content store fails its Nth
  write".
- `src/shared/db/rows.ts` has the unique-violation helper used by other Postgres repositories.
- Errors: `UnprocessableEntityError(code, message, details)` (422), `CodedConflictError(code, message, details)` (409);
  503 is used for a failing content store on upload (spec 028).
- Precedent for a fence: `content-items.uploads.ts` checks `claims.holds(key, owner)` before each write and throws a
  `ConflictError` when a stale-claim takeover handed the key to a retry. Precedent for shutdown: spec 028 FR-017 (a
  running extraction starts no new write and fails with 503 "The server is restarting. Upload again in a minute.");
  `AppDeps.shutdownSignal` is already passed to `buildCms`.
- `AppDeps.rateLimits.now` already exists (`() => number`), so a bare `now` on `AppDeps` would be ambiguous (R10).
- `ContentItemPatch` cannot set pack fields; `contentItems.insert` replaces a row with the same id.
- The users table has no name column; the session table has a nullable `name` (identity provider display name).
- The live-version guard (spec 029) flags `/\.status\b/`, `/Math\.max\(/` and version comparisons in guarded folders.
- `V2GenerateError` carries `file` and `issues: { path, message }[]`; it does not name the language of an index issue.
- Each migration task updates the head migration lines in `src/shared/db/__tests__/rollback.db.feature` and
  `scripts.db.feature` (head today `0026_requirements`, `of 27`) — spec 029 tasks note.

## R1. Feature layout

- **Decision**: `src/features/revisions/` with `index.ts` (`revisionsModule`), `revisions.routes.ts`,
  `revisions.service.ts`, `revisions.snapshot.ts` (the loader), `revisions.start.ts` (the start-retry helper, R3),
  `revisions.repository.ts` / `.mock.ts` / `.postgres.ts` / `.fixtures.ts` (empty list), `revisions.schema.ts`,
  `revisions.validation.ts`, `revisions.types.ts`, `revisions.errors.ts`, and `__tests__/`. The CDN purger port is
  shared infrastructure: `src/shared/cdn/cdn-purger.ts` (`CdnPurger` + `createNoopCdnPurger()`), so CLT-216 replaces
  only the implementation.
- **Imports**: `@/features/v2-publish` (`generateV2Files`, `V2GenerateError`, `V2Snapshot`), `@/features/v2-format`
  (`createV2Validator`, `indexPath`, `packManifestPath`, types), `@/features/language-apps` (`LanguageAppsBuilder`
  type), `@/features/languages` (`LanguagesRepository` type) — public `index.ts` only. The service itself takes ports.
- **Live-version guard: not joined.** `src/features/revisions` is **not** added to `LIVE_VERSION_GUARDED_FOLDERS`: the
  guard's rules would flag ordinary code there (`res.status(201)` matches `/\.status\b/`, a `Math.max(` for the next
  number matches `/Math\.max\(/`). Nothing is lost: the loader never chooses pack versions; it only calls the spec 029
  builder (`assembleLanguageApps` inside `buildAll`), whose folder is already guarded.

## R2. Data model: one `revisions` table

- **Decision**: `revisions` with `number integer primary key`, `state text not null` (check `running|published|failed`),
  `started_by text not null`, `bucket text not null`, `started_at timestamptz(3) not null`, `finished_at
  timestamptz(3)`, `files json`, `summary json`, `warnings json not null default '[]'`, `error json`. Partial unique
  index `revisions_one_running` on `(state) where state = 'running'`. No foreign keys, no seq (the number orders rows).
- **Heads**: `RevisionHead = Omit<RevisionRecord, 'files'>`. `findLive` and `findRunning` return heads (the Postgres
  queries select only those columns, so a status call never loads files); only `findByNumber` returns `files`.
- **State column**: plain `text` + check constraint, not `statusColumn` / `assertTransition` from
  `src/shared/state-machine`. The only transitions are `running → published | failed`, and they are enforced by the
  conditional updates (`WHERE number = ? AND state = 'running'`, R6), which also make them race-safe. Recorded in the
  plan's Complexity Tracking.
- **Rationale**: one row per attempt is enough for AC8, the live query and the lock; files are small (KBs per
  language). A child table per file adds joins for no gain now; CLT-220 can read `files` back as they are.

## R3. Starting a publish: the number, the lock and the stale rule (AC2, AC9)

- **Decision**: `repository.start({ startedBy, bucket, startedAt, staleBefore })` does, atomically:
  1. mark every `running` row with `started_at < staleBefore` as `failed`, `finished_at = startedAt`, error
     `{ code: 'PUBLISH_TIMED_OUT', message: 'Did not finish within 10 minutes' }`;
  2. if a `running` row is left, return `{ started: false, running: <head> }`;
  3. else insert `{ number: max(number) + 1 (1 when empty), state: 'running', … }` and return
     `{ started: true, revision: <head> }`.
- **Postgres race**: steps 1-3 run in one transaction. A simultaneous start can make the insert hit a unique
  violation (the partial index or the primary key). The violation is caught **outside** the transaction (the aborted
  transaction cannot be queried), then a fresh query `findRunning(staleBefore)` runs: a running row → `started: false`
  with it; none (the winner already finished or failed) → run the transaction again, at most 3 attempts in total, then
  rethrow. The retry loop is a small pure helper `startWithRetry({ attempt, findRunning, isUniqueViolation,
  maxAttempts })` in `revisions.start.ts`, unit-tested with fakes (deterministic); the repository contract adds the
  "two starts at once" scenario on both implementations. Mock: the steps run synchronously, so they are atomic in one
  process.
- **Stale rule**: `STALE_AFTER_MS = 600_000`, exported from the service; `staleBefore = now - STALE_AFTER_MS`;
  `releasesAt = startedAt + STALE_AFTER_MS`.
- **Clock**: the application clock (`deps.now`) gives both `startedAt` and `staleBefore`; the database's `now()` is
  never used, so the mock and Postgres agree and tests control time.
- **Alternatives rejected**: an advisory lock (not visible in data, not testable on the mock); `SELECT … FOR UPDATE` on
  the latest row (does not cover the empty table).

## R4. Gathering the generator's input (spec 031 hand-off)

- **Decision**: add `buildAll(codes?)` to the spec 029 builder (`createLanguageAppsBuilder`): one
  `loadLanguageAppsInputs(deps, codes)` and one `assembleLanguageApps(inputs, code)` per code, returned in the given
  order (`LanguageAppList[]`). The codes are required (the review sketched `codes?`): the builder does not know the
  language list, so "every language" is the caller's `languages.findAll()`. `createV2SnapshotLoader(deps)`
  in `revisions.snapshot.ts` depends on `{ languages: Pick<LanguagesRepository, 'findAll'>; apps:
  Pick<LanguageAppsBuilder, 'buildAll'> }` and returns `({ revision, publishedAt }) => Promise<V2Snapshot>`:
  `languages.findAll()`, then `apps.buildAll(codes)`, zipped into the snapshot. The "inputs loaded once" check lives in
  the language-apps tests (`language-apps.load.feature`). `src/app.ts` wires `createLanguageAppsBuilder({ contentItems,
  engines, overrides: repos.languageAppOverrides })` and `repos.languages`; the service only sees the port
  `loadSnapshot`.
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
  Stored with the outcome as soon as the files are generated, also when the publish then fails. A "nothing to
  publish" refusal stores the generated empty index.
- `summary`: `{ languageCount, appCount }` from the generated index (`languages.length`, sum of `appCount`); `0/0`
  for nothing to publish.
- `warnings`: `{ code, message }[]`; today only `CDN_PURGE_FAILED`.
- `error` (failed only): `{ code, message, details? }`, the same code and details the answer carries.
- `bucket`: see R12.

## R6. The publish flow (service)

The existence check and the write sequence are their own service functions, `checkReferences(files)` and
`writeFiles(number, files)`, so CLT-220 rollback reuses them.

1. `start` (R3). Not started → `409 PUBLISH_RUNNING`, details `{ number, startedBy, startedAt, releasesAt }`, message
   "A publish started by <email> at <time> is still running; try again after <releasesAt>".
2. `loadSnapshot` and `generateV2Files`. `V2GenerateError` → fail `V2_INVALID_FILE` (422, details `{ revision, file,
   issues: [{ field, message, langCode? }] }`: `field` = the issue's JSON Pointer; `langCode` when the failing file is
   a language file, taken from its path; index issues carry none and CLT-211 shows a generic message for them).
3. Index with no language → fail `NOTHING_TO_PUBLISH` (422, message "Nothing to publish: make at least one language
   Active and give it an app whose packs are ready.", details `{ revision }`), storing the empty index and a 0/0
   summary.
4. Keep the generated files in memory; `finish` and `fail` write them with the outcome (one update per publish).
5. `checkReferences(files)`: collect `MissingFile` candidates for every pack (`packManifestPath(pack.id)`, kind from the
   pack's `kind`: `lang-pack`, `engine-pack`, `core-pack`) and icon (`app.icon.path`, kind `icon`, `packId` = the
   language pack id) of every app in every language file (parsed), with `langCode`, `appId`, `engine`. Check each
   distinct path once with `contentObjects.exists`, at most 8 at a time (an inline limit, no helper module). Missing →
   fail `MISSING_FILES` (422, message "<n> file(s) the published apps need are missing from the content bucket.
   Re-upload the pack in the Library.", details `{ revision, missing }` sorted by language code, app id, path). A
   storage error → fail `STORAGE_UNAVAILABLE` (503).
6. **Fence** (FR-017): `repository.holds(number)` and `shutdownSignal?.aborted`. Not held → `409 PUBLISH_TAKEN_OVER`
   (no `fail`: the takeover already failed the row), details `{ revision, written: [], indexWritten: false }`, message
   "This publish took longer than 10 minutes and another one took over; nothing was written." Aborted → fail
   `PUBLISH_INTERRUPTED`, `503` "The server is restarting. Publish again in a minute.", details `{ revision, written:
   [], liveChanged: false }`.
7. `writeFiles(number, files)`: write each language file (index order) with `putBytes(path, utf8Bytes,
   'application/json', { cacheControl: 'public, max-age=60' })`, one at a time; then the **fence again** (as step 6,
   with `written` = the language files written: "…; <n> language file(s) were already written and are live. Publish
   again." and `liveChanged: written.length > 0`); then `index.json`. A write failure → stop, fail
   `PUBLISH_WRITE_FAILED` (503, details `{ revision, failedPath, written, liveChanged: written.length > 0 }`, message
   "Publish stopped part-way: <n> language(s) were already updated for app users. Publish again to finish." when
   `liveChanged`, else "Publish failed before anything was written. Publish again."). The UTF-8 bytes are encoded once
   per file (hand-off d).
8. `purger.purge([indexPath(), ...written language paths])`. A rejection → warning `CDN_PURGE_FAILED`
   ("The CDN cache could not be cleared: <message>"). No retry.
9. `repository.finish(number, …)` → `201`. `finish` returns `undefined` when the row is no longer `running` (taken
   over inside the window after the last fence) → `409 PUBLISH_TAKEN_OVER`, details `{ revision, written,
   indexWritten: true }`, message "This publish was taken over after its files were written: index.json and <n>
   language file(s) are live, but the revision is recorded as failed. Publish again to record a revision."
- Any other error between 1 and 9 → the revision is failed with `INTERNAL_ERROR` (message kept server-side only) and
  the error is rethrown (500 by the error handler). If `finish` itself throws a database error after `index.json` was
  written, the service logs it at error level with the revision number and rethrows; the row stays `running` until the
  10-minute rule fails it (accepted).
- **Conditional outcomes**: `finish` and `fail` update `WHERE number = ? AND state = 'running'` and return `undefined`
  when no row matched, so a timed-out row is never overwritten. **Accepted window**: between the last `holds` check and
  the `index.json` put a takeover can still happen; the result is step 9's answer, and the next publish rewrites a
  coherent set.

## R7. Errors and status codes

| Case | Status | Code | Revision | `details.revision` |
| --- | --- | --- | --- | --- |
| Not signed in | 401 | `UNAUTHENTICATED` | none | — |
| Bearer token | 403 | `FORBIDDEN` (session message) | none | — |
| Contributor session | 403 | `FORBIDDEN` (role message) | none | — |
| Body not `{}` | 400 | `VALIDATION_ERROR` | none | — |
| Another publish running | 409 | `PUBLISH_RUNNING` | none | — (`details.number` = the running one) |
| Generator refuses | 422 | `V2_INVALID_FILE` | failed | yes |
| Nothing to publish | 422 | `NOTHING_TO_PUBLISH` | failed | yes |
| Missing pack or icon | 422 | `MISSING_FILES` | failed | yes |
| Storage error on check | 503 | `STORAGE_UNAVAILABLE` | failed | yes |
| Write failure | 503 | `PUBLISH_WRITE_FAILED` | failed | yes |
| Server shutting down | 503 | `PUBLISH_INTERRUPTED` | failed | yes |
| Taken over (10-minute rule) | 409 | `PUBLISH_TAKEN_OVER` | failed (by the takeover) | yes |
| Purger failure | 201 | — (warning `CDN_PURGE_FAILED`) | published | — (the body is the revision) |

The 503s are feature `AppError` subclasses in `revisions.errors.ts` (`ServiceUnavailableError` has a fixed code); the
409s use `CodedConflictError`.

## R8. Routes and access

- Mount `{ path: '/api/revisions', access: 'signed-in', router }` next to `/api/publishing`.
- `router.post('/', sessionOnly, editorOnly, …)` with `sessionOnly = requireSession()` and
  `editorOnly = requireRole(EDITOR_ROLES)`, in that order (AC16).
- `router.get('/live', …)` with no extra guard (every role, session or bearer). Answer `{ live: Revision | null,
  running: { number, startedBy, startedAt, releasesAt } | null }`; `running` comes from `findRunning(now -
  STALE_AFTER_MS)`, so a row older than 10 minutes is not reported.
- Body: `publishRequestSchema = z.object({}).strict()` applied to `req.body ?? {}`.
- OpenAPI: `createRevision` (`security: [cookieAuth]`, `x-roles: [admin, user]`, 201/400/401/403/409/422/503) and
  `getLiveRevision` (global security, `x-roles: [admin, user, contributor]`, 200/401); schemas `Revision`,
  `RevisionSummary`, `RevisionWarning`, `RunningRevision`, `LiveRevision`, `MissingFile`.

## R9. Negative contract test and mutation evidence (AC17)

- **Decision**: refactor the security comparison in `src/shared/http/__tests__/contract.steps.ts` into a local
  function `securityMismatches(contract)` (no behaviour change), and add a Scenario Outline: "Given the contract
  documents `POST /api/revisions` with <security>" (a deep copy of the loaded contract), "Then the security check
  should report `POST /api/revisions`", examples `bearerAuth, cookieAuth` and `bearerAuth`. The real document must
  still pass the existing scenario.
- **Mutation evidence**: a task removes `sessionOnly` from the route (and, separately, changes the contract entry) in
  the working tree only, runs the AC14-AC17 scenarios, records which fail, restores, re-runs green, and commits the
  record as `specs/032-revisions/evidence/session-guard.md`. The temporary edits are never committed. The record names
  the two scenarios that **cannot** fail by design, and why:
  - the AC15 **anonymous** row: `requireAuth` on the mount answers 401 before any route guard, with or without
    `sessionOnly`;
  - the T008 **negative contract** scenario under the openapi mutation: it builds its own copy of the contract with
    bearer security, so changing the real entry does not change its input (its red during T008's own Red step is not
    counted as evidence).

## R10. Dependencies wiring and test data

- **Deps shape**: `AppDeps.revisions?: { purger?: CdnPurger; now?: () => Date; contentTarget?: string }`, added to the
  `CmsDeps` `Pick` (`'revisions'`; `'shutdownSignal'` is already there). Defaults: no-op purger, `() => new Date()`,
  `contentTarget` `'memory'`. A bare `now` is avoided because `RateLimits.now` exists. `src/server.ts` passes
  `revisions: { contentTarget }` (R12).
- **Test context**: `createTestContext` passes `revisions: { purger: <recording fake>, now: () => new
  Date('2026-11-20T09:30:00.000Z') }` (`contentTarget` stays `memory`).
- **Shared steps in `test/support/api-steps.ts`** (API steps live there):
  - `Given the language "<code>" can be published with the app "<engine>"` — reads the language's live `lang` pack and
    the engine's live `engine` pack (`findById`) and stores each again with `repositories.contentItems.insert` (which
    replaces a row of the same id) with `packBytes` set and, on the lang pack, `iconBytes` and `iconSha256`; then puts
    their pack manifests and the icon in the content store. Repository calls only, so it works on the mock and on
    Postgres.
  - `Given the pack manifest of the "<code>" "<engine>" <kind> pack is missing from the content store`.
  - `Given the CDN purger fails` / `Then the CDN purger should have been asked to clear:` (table).
  - `Given a publish started by "<email>" is running` / `… <n> minutes ago is running` (through
    `repositories.revisions.start` with a start time relative to the fixed clock).
  - `Then the content store should hold "<path>" typed "<type>" with Cache-Control "<value>"`,
    `Then the content store file "<path>" should have revision <n>`, `Then the content store should not hold "<path>"`.
  - `Then there should be no revision` / `Then revision <n> should be "<state>"` (added with the access scenarios).

## R11. Tests per layer

- `revisions.repository.feature` (contract, mock + Postgres): first start → 1; next → max + 1 (failed rows count);
  start while running → not started with the runner; stale running row → failed and the new one starts; two starts at
  once → one started; `holds` true while running, false once failed or published; `finish` / `fail` store every field
  and leave a non-running row unchanged (return undefined); `findLive` / `findRunning` return heads; `files` keep key
  order; the bucket is stored.
- `revisions.start.feature` (pure helper, fakes): first attempt wins; unique violation + a running row → not started;
  unique violation + no running row → retried and started; three violations without a running row → the error is
  rethrown.
- `language-apps.load.feature`: `buildAll(codes)` loads the inputs once and returns the lists in order.
- `revisions.snapshot.feature`: languages zipped with their lists.
- `revisions.service.feature` (fakes for repository, store, purger, clock, loader, shutdown signal): the flow of R6
  step by step, every row of R7 from 409 down.
- `revisions.api.feature`: access and contract-shaped scenarios (AC1, AC11, AC12, AC14-AC16) and the end-to-end
  publish scenarios (AC3-AC7, AC9, AC10, AC13).
- `contract.feature`: AC17.

## R12. The bucket on each revision

- **Decision**: `bucket text not null`. `src/server.ts` computes `contentTarget` from `contentConfigOf(env).storeConfig`:
  the bucket name for the `gcs` driver, `local` for the local folder; tests leave the default `memory`. The service
  writes it on `start`. `findLive` does **not** filter by bucket (an environment has one bucket; the value is for audit
  and the safety checks of later tickets).
- **Why**: copying a database between environments (CLT-217) or rolling back (CLT-220) must never pair revisions with
  another environment's bucket.
