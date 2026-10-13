# Tasks: App management

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/app-management-contract.md](contracts/app-management-contract.md), [contracts/apps-api.md](contracts/apps-api.md),
[quickstart.md](quickstart.md)

One commit per task (constitution VIII). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80 %) and
`npm run test:db` pass before each commit. Scenarios are written first and seen to fail (Red) inside each task.
Order: schema/repository, validator, schema-discovery foundations, service + routes per resource, public endpoint,
language guard.

## Phase 1: Persistence

- [X] T001 [US2, US4] Apps schema, migration, repository (mock + Postgres), seed.
  - **Red first**: `src/features/apps/__tests__/apps.repository.feature` + `apps.repository.contract.ts`, bound to
    the mock (`apps.repository.steps.ts`) and Postgres (`apps.repository.db.steps.ts`): the seed (FTM app, its
    schema byte-equal to the fixture file, one English starter content with 3 levels and the leading space kept in
    `FeedbackAudios[1]`); apps sorted by name; insert (taken name); update (patch, empty patch, rename to taken →
    `'taken'`, unknown → `'not-found'`); delete (`'in-use'` while it has contents, then deleted); content counts;
    contents: insert (unknown app → `'no-app'`, unknown language → `'no-language'`, same name+lang → `'taken'`,
    same name in another language allowed), list sorted and filtered by language without `data`, update (rename to
    taken, language change to an unknown language), delete; `countByLanguage`; a racing content insert and app
    delete never leave a content without its app. `scripts.db.feature` table counts include the new tables.
  - **Add**: `apps.schema.ts`, `npm run db:generate -- --name apps`, `apps.repository.ts`, `.mock.ts`,
    `.postgres.ts` (`countAppContentRows`, `seedApps`), `apps.fixtures.ts`, `fixtures/*.json`, `index.ts` (exports
    only), registration in `repositories.ts` (mock: `languageExists` + shared `lockLanguage`; Postgres:
    `lockLanguageForShare`), `schema.ts`, `seed.ts`.

## Phase 2: Validation

- [X] T002 [US1, US2, US4] Ajv schema checks, validator cache and issue mapping.
  - **Red first**: `apps.json-schema.service.feature`: the seeded FTM schema compiles and reports version 1.0.0; the
    seeded content validates against the seeded schema; a schema without `x-schema-version`, with a non-string or
    empty one, with an unknown keyword, with an unresolvable `$ref`, or that is not valid JSON Schema is refused with
    a message naming the problem; issues map to `{ path, message }` with `/` for the root and the extra property
    named; more than 50 issues are cut to 50 with the total kept; the cache compiles once per (app, version, schema
    text) and recompiles when the schema text changes under the same version.
  - **Add**: `ajv` dependency (`package.json`, `package-lock.json`), `apps.json-schema.ts`.

## Phase 3: Schema discovery foundations (contract v2)

- [X] T003 [US5] `schema_fetched_at` column.
  - **Red first**: `apps.repository.feature` (mock and Postgres): the seeded app has no fetch time; an inserted app
    keeps the fetch time it was given; an update can set a fetch time and clear it (`null`); an update without it
    keeps it.
  - **Add**: `schemaFetchedAt: instant('schema_fetched_at')` (nullable) in `apps.schema.ts`,
    `npm run db:generate -- --name apps_schema_fetched_at` (migration `0012`), `AppPatch` gains `schemaFetchedAt`,
    fixtures (`null`), contract helpers.

- [X] T004 [US5] Schema fetcher.
  - **Red first**: `apps.schema-fetcher.service.feature` (stubbed `fetch`, no network): `schemaUrlOf` for
    `http://localhost:8080/`, `https://x.org/ftm?x=1`, `https://x.org/ftm/#h`, `https://x.org/a/b.html`; a 200 JSON
    object is returned; the request is a GET with `Accept: application/json`, `credentials: 'omit'`, manual redirects
    and no cookie or authorization header; up to 3 redirects followed (relative `Location` resolved); a 4th refused;
    a redirect to `ftp:` or without `Location` refused; a non-http(s) URL refused before fetching; non-2xx, network
    error, declared size over the cap, streamed size over the cap (read cancelled), invalid JSON, a JSON array or
    `null`, and the deadline (short `timeoutMs`) each fail with a `SchemaFetchError` naming the reason.
  - **Add**: `apps.schema-fetcher.ts` (`schemaUrlOf`, `SchemaFetchError`, `SchemaFetcher`,
    `createHttpSchemaFetcher`).

## Phase 4: Service and routes

- [X] T005 [US1, US5] Apps API (`/api/apps`, `/api/apps/{id}`) and the per-mount JSON body limit.
  - **Red first**: `apps.api.feature` app scenarios: list (seed, sorted, `contentCount`, no `schemaUrl`/
    `schemaFetchedAt`), get (404, malformed 400, full app with `schema`, `schemaUrl`
    `http://localhost:8080/content-schema.json`, `schemaFetchedAt` null), create with `schema` (201 + Location,
    trimming, `schemaVersion` from the schema, `contentCount` 0, `createdBy`, `schemaUrl` derived, `schemaFetchedAt`
    null; duplicate 409; bad URL, empty name, invalid/non-compiling schema, unknown field → 400), patch (name, url →
    new `schemaUrl`, schema → new `schemaVersion` and `schemaFetchedAt` null; taken name 409; unknown 404; empty body
    200), delete (409 with contents, 204 without, 404), roles (401 anonymous, 403 for user and contributor on writes),
    a schema body over 100 kB is accepted. `apps.service.feature`: create uses the clock and id generator.
    Other routes keep the 100 kB limit; an anonymous large body to `/api/apps` is 401 (not parsed). Two versions of
    one schema sharing an `$id` compile (a PATCH keeping the FTM `$id`; a json-schema cache scenario, QA finding).
    Until T006, a create without `schema` is 400.
  - **Add**: `apps.validation.ts`, `apps.types.ts`, `apps.service.ts`, `apps.routes.ts`, `appsModule`,
    `Mount.jsonLimit` in `app.ts`, mount `/api/apps` (signed-in, 5 MB), openapi.yaml (`/api/apps`,
    `/api/apps/{id}`, schemas `AppSummary`, `App`).

- [X] T006 [US5] Create without `schema` and `POST /api/apps/{id}/schema/reload`.
  - **Red first**: api scenarios with a stub fetcher per test context: create without `schema` (201, fetched schema
    and version, `schemaFetchedAt` = now, the fetcher asked for the derived `schemaUrl`); fetch failure → 422
    `SCHEMA_FETCH_FAILED` naming the URL and reason, nothing created; a fetched schema that does not compile → 400;
    a taken name → 409 with no fetch; reload (200, new schema/version/`schemaFetchedAt`/`updatedAt`, contents keep
    their version); reload failure 422 and 400 leave the app unchanged; reload unknown 404, malformed 400, 401, 403
    for user and contributor. `apps.service.feature`: the fetcher is not called for an upload.
  - **Add**: `UnprocessableEntityError` (422, code given) in `src/shared/http/errors.ts`, `schemaFetcher` in
    `AppDeps`/`CmsDeps` (default: the real HTTP fetcher), the test context's stub fetcher and its steps, service and
    route, openapi.yaml (`/api/apps/{id}/schema/reload`, optional `schema`, the 422 response).

- [X] T007 [US2] Contents API (`/api/apps/{id}/contents…`).
  - **Red first**: api scenarios: list (seed summary without `data`, `?lang=en`, `?lang=fr` → [], unknown app 404),
    get (full with `data`; content of another app 404; unknown 404), create (201 + Location, `schemaVersion` stamped,
    `createdBy`/`updatedBy`; unknown language 400 with `details.0.path` `["langCode"]`; invalid data 422
    `CONTENT_INVALID` with JSON Pointer paths incl. `/`; same name+lang 409, other language fine; unknown app 404;
    a ~1.5 MB document accepted; over 5 MB 413), patch (rename; re-stamps `schemaVersion` after the app schema
    changed; an app schema update leaves existing contents with their old version; invalid data 422; taken 409;
    unknown language 400), delete (204, then 404), roles (401, 403 contributor on writes, reads allowed).
  - **Add**: content service methods and routes (422 through `UnprocessableEntityError`), openapi.yaml
    (`/api/apps/{id}/contents`, `/api/apps/{id}/contents/{contentId}`, `AppContentSummary`, `AppContent`, the 422
    response).

- [X] T010 [US4] Re-sync the seed to the FTM content schema 2.0.0 (ftm-cms 6e50ea5d). Done after T005, before T006
  (added on the orchestrator's request when the schema landed; the number follows the existing IDs).
  - **Red first**: `apps.repository.feature`: the seeded app and content are at `2.0.0` and the schema equals the fixture
    file; `apps.json-schema.service.feature`: the seeded schema compiles at `2.0.0`, has no `$id`, the fixture file's
    sha256 is `e9f0650675c64cfafea8a50d3d705cf8ee11519574cb6ef1272b6ccec9691dc0`, and the English starter still validates;
    `apps.api.feature`: the seed is listed and read at `2.0.0`.
  - **Add**: `fixtures/ftm-content-schema.json` = `git -C ftm-cms show 6e50ea5d:content-schema.json` (LF bytes),
    `FTM_SCHEMA_VERSION = '2.0.0'` in `apps.fixtures.ts`. `db:seed` leaves an existing local FTM row as it is
    (idempotent); `db:reset` picks up the new seed.

## Phase 5: Public content and launch URL

- [X] T008 [US3] Public content endpoint, any-origin CORS, `PUBLIC_API_BASE` and `publicUrl`.
  - **Red first**: api scenarios: anonymous GET returns exactly the stored document with `Access-Control-Allow-Origin: *`,
    no credentials header and `Cache-Control: no-store`, from an allowed origin, a foreign origin and no origin;
    preflight from a foreign origin → 204 with `*`; a session cookie is not needed and not used; unknown id 404 with
    `*`; malformed id 400; a foreign origin still gets no CORS headers on `/api/apps`; contents carry `publicUrl`
    (request origin; `PUBLIC_API_BASE` when set). `env.feature` / `env-docs.feature` / `app-options.feature` /
    `deploy-env` scenarios for `PUBLIC_API_BASE` (optional, absolute http(s), trailing slash removed).
  - **Add**: `Mount.anyOrigin` + `createCors({ anyOriginPaths })`, public router, `publicApiBase` in `AppDeps` and
    `appOptionsFromEnv`, `PUBLIC_API_BASE` in `env.ts`, `.env.example`, `env.README.md`,
    `scripts/ci/check-deploy-env.sh`, openapi.yaml (`/api/public/contents/{contentId}`, `publicUrl`).

## Phase 6: Language guard

- [X] T009 [US2] Deleting a language that app contents use is refused.
  - **Red first**: `languages.api.feature`: a language with only app contents → 409 mentioning "app contents"; after
    deleting them → 204. `languages.service.feature`: the port is consulted. `language-references.feature` (mock and
    Postgres): a content create for a deleted language reports `'no-language'`; deleting a language an app content
    uses reports `'in-use'`; racing deletes and content creates never leave a content without its language.
  - **Add**: `countAppContents` port in the languages service (message), reference count in `repositories.ts`
    (mock and Postgres) includes app contents, wiring in `app.ts`.

## Phase 7: Fixes found while verifying

- [X] T011 [US5] Name the reason of a refused connection in `SCHEMA_FETCH_FAILED`.
  - Found by booting the built server: fetching `http://localhost:8080/content-schema.json` with nothing listening
    answered "the request failed (fetch failed: )", because Node's cause is an `AggregateError` (IPv6 and IPv4
    attempts) with an empty message.
  - **Red first**: `apps.schema-fetcher.service.feature`: an `AggregateError` cause names its first inner error; a
    cause with only a `code` names the code.
  - **Add**: the cause description in `apps.schema-fetcher.ts`.

## Phase 8: QA round 1 (2026-10-13)

- [X] T012 [US1] The `/api/apps` body-limit bypass matches paths case-insensitively, like routing and CORS.
  - **Red first**: `apps.api.feature`: an anonymous 300 kB body to `/API/APPS` is 401 (not parsed before sign-in); an
    admin's 300 kB schema to `/API/Apps` is 201.
  - **Add**: lower-cased comparison in `src/app.ts`.

- [X] T013 [US1, US5] Refuse app URLs with a username or password.
  - **Red first**: `apps.api.feature`: create and PATCH with `http://user:pw@host/` or `https://user@host/` → 400
    `VALIDATION_ERROR` on `url`; nothing echoes the credentials.
  - **Add**: the check in `apps.validation.ts`; openapi `url` description.

- [X] T014 [US5] `schemaUrl` drops a last path segment that names a file (contract §4 amendment).
  - **Red first**: `apps.schema-fetcher.service.feature` outline: `http://localhost:8080/index.html?x=1#y` →
    `http://localhost:8080/content-schema.json`, `https://x.org/a/b.html` → `https://x.org/a/content-schema.json`;
    `apps.api.feature`: an app at `.../index.html` shows that `schemaUrl` and is fetched there.
  - **Add**: `schemaUrlOf`; openapi `schemaUrl` description.

- [X] T015 [US1, US2] An app schema changed without a new `x-schema-version` applies to the next content write.
  - **Red first**: `apps.api.feature`: PATCH the FTM schema keeping 2.0.0 but requiring a new property, then a content
    PATCH is 422 naming it, and a valid one is 200.
  - **Add**: nothing expected (the validator cache keys on the schema text, R2); test only.

## Phase 9: QA round 2 (2026-10-13)

- [ ] T016 [US5] Never follow a redirect to a URL with credentials, and never echo userinfo in a fetch failure.
  - Found by QA: `302 Location: http://u:secret@127.0.0.1/` was followed; Node's fetch then threw "Request cannot be
    constructed from a URL that includes credentials: http://u:secret@…", which reached the 422 message.
  - **Red first**: `apps.schema-fetcher.service.feature`: such a redirect fails with "redirected to a URL with
    credentials" and nothing is requested from it; a network error whose message quotes a URL with userinfo is
    reported without the userinfo.
  - **Add**: the redirect check and a userinfo scrub of wrapped error reasons in `apps.schema-fetcher.ts`.

## Dependencies

T001 → T002 → T003 → T004 → T005 → T010 → T006 → T007 → T008; T009 needs T001 and T007 (contents via the API); T011 needs T004; T012–T015 follow T011; T016 follows T015. Sequential
(one shared app wiring). Renumbered on 2026-10-13 for contract v2: T003, T004 and T006 are new; the former T003–T006
are now T005, T007, T008 and T009.
