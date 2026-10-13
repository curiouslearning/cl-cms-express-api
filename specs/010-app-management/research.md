# Research: App management

## R1 — Validator: Ajv 8 `Ajv2020`, strict, one instance per compile

- **Decision**: `ajv@^8.17.1` (pure JavaScript, passes the install guard). `new Ajv2020({ strict: true, allErrors: true })`
  plus `ajv.addKeyword({ keyword: 'x-schema-version', schemaType: 'string' })`. A **new Ajv instance per compile**.
- **Why**: Ajv registers a compiled schema under its `$id`; two apps (or two versions of one app) sharing an `$id`
  would collide in one instance ("schema with key or id already exists"). Compiles are rare (cached, R2), so a fresh
  instance costs nothing that matters. `allErrors` gives editors every problem at once; the list is bounded (R3).
- **Checked**: the FTM schema (de2234a1, 1.0.0, and 6e50ea5d, 2.0.0) compiles in strict mode; the full `ftm_english.json` (150 levels) and the
  3-level starter validate; `$ref` to an unknown URL, unknown keywords and `format` (no format plugin) fail to
  compile, which the API reports as 400.
- **Alternatives**: `ajv-formats` (rejected for now, YAGNI: the FTM schema uses no `format`; open question for the
  human); one shared instance with `removeSchema` (rejected: error-prone with nested `$id`s).

## R2 — Validator cache key

- **Decision**: cache compiled validators in a bounded map (50 entries, oldest evicted) keyed by
  `appId`, `schemaVersion` and a SHA-256 of the schema's JSON text.
- **Why**: the contract asks for a cache per (appId, schemaVersion); an admin can, however, change a schema without
  bumping `x-schema-version`. Keying by version alone would keep validating against the old schema (and, on Cloud
  Run, each instance has its own cache, so invalidating on update is not enough). Hashing a ~10 kB schema per write
  is negligible.

## R3 — 422 error list

- **Decision**: each Ajv error → `{ path: instancePath || '/', message }`. `additionalProperties` errors name the
  property (`must NOT have additional property "x"`), others use Ajv's message (`required` already names it). Keep
  the first 50; the message says how many there were: `Content does not match the app schema 1.0.0 (3 problems)`.
  Envelope: `{ error: { code: 'CONTENT_INVALID', message, details } }`, status 422.
- **Why**: the contract's `errors:[{path,message}]` inside the project's envelope; the envelope's `details` is where
  issues live by convention (constitution IV), so the frontend reads `error.details` for both 400 and 422.

## R4 — Body size

- **Decision**: the mount table gains an optional `jsonLimit`. The global 100 kB JSON parser skips mounts that set it;
  those mounts parse JSON **after** their access guard with their own limit. `/api/apps` uses 5 MB.
- **Why**: a full FTM language file is 0.7–2 MB; raising the global limit would let anonymous callers send 5 MB
  bodies everywhere. Parsing after authentication keeps the large limit behind sign-in.

## R5 — Public endpoint CORS

- **Decision**: the mount table gains `anyOrigin: true`. `createCors` receives those mount paths and, for requests
  under them, sends `Access-Control-Allow-Origin: *` (never `…-Credentials`) on every response and answers preflights
  with `GET, OPTIONS`. The router adds `Cache-Control: no-store`. The mount is `public` (no guard).
- **Why**: the launched app runs on another origin (`http://localhost:8080`, a CDN later) that is not on the CMS
  allowlist, and fetches without cookies. Handling it in the shared CORS middleware covers preflights and error
  responses, which a route-level header would miss.

## R6 — Public base URL

- **Decision**: activate the planned `PUBLIC_API_BASE` ("the public API origin", env.README.md) as an optional server
  variable (absolute http(s) URL, trailing slash removed). Contents carry
  `publicUrl = <base>/api/public/contents/<id>`; with no base, the request origin (`req.protocol://req.host`, which
  honours `TRUST_PROXY`).
- **Why**: one variable for "where the API is reachable from outside" instead of a second, overlapping one; the
  request-origin fallback works locally (directly or through the frontend's dev proxy) without configuration.
- **Frontend**: `launchUrl = app.url + (app.url.includes('?') ? '&' : '?') + 'content=' + encodeURIComponent(content.publicUrl)`.

## R7 — References without foreign keys

- **Decision**: as in spec 009. `app_contents` rows refer to `apps.id` and `languages.code` without foreign keys.
  Postgres: a content insert (or a language change) locks the app row `FOR SHARE` and the language row `FOR SHARE`
  (`lockLanguageForShare` from the languages feature, wired in `repositories.ts`); an app delete locks its row
  `FOR UPDATE` and counts contents; a language delete locks its row `FOR UPDATE` and counts phonics rows **and** app
  contents (`countAppContentRows`). Mocks: one tick per write plus the shared per-language keyed lock.
- **Why**: FR-009/FR-010 without foreign keys (spec 008 convention), the same outcomes in both data sources.

## R9 — Schema fetcher (contract v2 §4)

- **Decision**: `createHttpSchemaFetcher` over the platform `fetch` (Node ≥ 22), injectable. One deadline
  (`AbortSignal.timeout(10 s)`) covers the whole fetch: every hop and the body. `redirect: 'manual'`: on
  301/302/303/307/308 the fetcher resolves `Location` against the current URL, refuses a non-http(s) target, and stops
  after 3 hops. A declared `Content-Length` over 5 MB fails before reading; the body is read as a stream and the read
  is cancelled as soon as 5 MB is exceeded. `credentials: 'omit'`, only `Accept: application/json` is sent; Node's
  `fetch` has no cookie jar. The body is parsed with `JSON.parse`; arrays, `null` and scalars are refused.
- **Why**: no new dependency (constitution VII); manual redirects are the only way to cap hops and schemes; the
  stream cap protects memory when the server lies about or omits `Content-Length`.
- **Tests**: the fetcher's scenarios pass a stubbed `fetch` returning `Response` objects (including an endless
  streaming body, and an abort-aware hang with a short `timeoutMs`); API scenarios inject a stub `SchemaFetcher`
  through `AppDeps.schemaFetcher`. Nothing touches the network or needs the FTM fork.
- **Server wiring**: `createApp` defaults to the real fetcher, whatever `DATA_SOURCE` is; the test harness always
  passes a stub.
- **Alternatives**: `node:http` by hand (more code for the same caps); automatic redirects (cannot cap hops or
  schemes); blocking private addresses (deferred by the contract, recorded as an MVP risk).

## R10 — ReDoS (contract §4, recorded after QA round 1)

- **Risk**: Ajv compiles a schema's `pattern` (and `patternProperties`) to a JavaScript `RegExp`, which has no time
  limit. An admin can register a schema whose pattern backtracks catastrophically, so a crafted (or merely long)
  string in a content write blocks the instance's event loop.
- **Decision**: accepted MVP risk (admin-only, as the contract says), recorded next to SSRF. Mitigations deferred: a
  linear-time regex engine for Ajv (`code.regExp`, e.g. `re2`, which needs a native build and is therefore excluded
  by constitution V), a safe-regex check at schema upload, or validating in a worker with a time budget.

## R8 — Seed files

- **Decision**: `src/features/apps/fixtures/ftm-content-schema.json` = `git show 6e50ea5d:content-schema.json` of
  `ftm-cms` (byte-identical LF file, sha256 `e9f0650675c64cfafea8a50d3d705cf8ee11519574cb6ef1272b6ccec9691dc0`,
  `x-schema-version` 2.0.0, no `$id`; it replaced the 1.0.0 copy from de2234a1 in T010; the working copy is not used
  because it may have CRLF line endings); `src/features/apps/fixtures/ftm-english-starter.json` = the source
  `ftm_english.json` parsed, `Levels` cut to the first three, re-serialised with two-space indentation (every string
  unchanged, including leading spaces); it validates against 2.0.0 unchanged (so does the full 150-level file). Both are imported as JSON modules (`resolveJsonModule`), so they ship inside
  the build; nothing reads another repository at run time.
- Fixed, readable UUIDs (phonics uses the `10…`–`30…` prefixes): app `40000000-0000-4000-8000-000000000001`,
  content `50000000-0000-4000-8000-000000000001`. Created by
  `admin@curiouslearning.org` at `2026-10-13T00:00:00.000Z`.
