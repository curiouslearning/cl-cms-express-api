# Research: CMS API contract (002)

Each decision lists what was chosen, why, and what was rejected. "Baseline" means commit `168ad31`.

## R1. Paths: REST nouns, not the POC's paths (D1)

- **Decision**: keep the baseline's resource paths (`/api/languages`, `/api/content-items`, `/api/manifests`,
  `/api/users`, `/api/mcp-tokens`, `/api/engines`, `/api/engine-slugs`, `/api/publishing`). Add `/api/session`
  (singleton: sign-in `POST`, sign-out `DELETE`) and `/api/core-slugs` (flat collection with an `?engineSlug=` filter).
  Replace `/api/publishing/jobs[/:id]` with `POST /api/publishing/rebuild-requests` and
  `POST /api/publishing/publish-requests`.
- **Rationale**: the SPA needs every core slug across engines (`slugs.cores()`), and a flat collection with a filter
  serves both that and per-engine lists through one path. The SPA's delivery model has no job ids, only singleton
  rebuild/publish states with revision counters. A "request" resource that answers 202 describes queued,
  coalesced work honestly, and `Location` points at the status (`/api/publishing`).
- **Rejected**: copying the POC (`/api/admin/*`, `/api/allowlist`, verbs like `/promote`), which D1 rules out.
  Keeping `/api/engine-slugs/:engineSlug/core-slugs` beside a flat list, because two paths for one collection
  invite drift. Keeping job resources, because no SPA screen needs a job id and coalescing makes one request map to
  many jobs.

## R2. No response envelopes; null for absent values

- **Decision**: collections are bare arrays and single resources are bare objects. Absent values are `null` in
  responses (records keep `""` internally where the baseline already does; services map them). Inputs accept `""` or
  `null`.
- **Rationale**: this is what the baseline already returns, it keeps 132 existing scenarios valid, and the SPA's
  client unwraps nothing. `null` removes the SPA's normalisation rule for `""`.
- **Rejected**: `{ items }` / `{ data }` envelopes. They exist mainly for pagination, which no CMS list needs yet
  (YAGNI).

## R3. Credentials: ordered strategies behind the existing `AuthProvider` port

- **Decision**: `src/shared/auth/auth.ts` gains a generic `createAuthProvider(strategies)` and a `credential` field on
  `CurrentUser` (`'session' | 'bearer'`). A strategy returns `skip` (not mine), `deny` (mine but invalid → 401) or a
  user. Order: bearer (`Authorization: Bearer`), then the test header (only when enabled), then the session cookie.
  Feature-specific rules live in the features that own them and are exported from their `index.ts`:
  - `mcp-tokens`: `createBearerStrategy`, which hashes the token, finds it, and caps the role (`edit` → `user`,
    `upload` → `contributor`, never above the owner);
  - `session`: `createSessionStrategy` (cookie → session → email);
  - `users`: `findAllowlisted` (email → role), which every strategy calls on every request.

  `app.ts`/`server.ts` compose them.
- **Rationale**: the constitution keeps business rules out of `src/shared/` and forbids importing feature internals.
  Re-reading the allowlist on every request gives "removed users lose access immediately" (POC rule) for free.
- **Rejected**: one monolithic mock provider in `users` (the baseline). It can't express bearer tokens or sessions
  without importing other features. A JWT session instead of server-side sessions, because sign-out would not be
  able to revoke it.

## R4. Session cookie without a new dependency

- **Decision**: a new feature `src/features/session/` owns `SessionsRepository` (`insert`, `findById`, `deleteById`),
  an in-memory mock, the mock sign-in service and the routes `GET /api/me`, `POST /api/session` and
  `DELETE /api/session`. The cookie is `cl_cms_session` = 32 random bytes as base64url, set with Express's built-in
  `res.cookie` (`httpOnly`, `sameSite: 'lax'`, `path: '/'`, `secure` in production). It is read with a ~10-line
  parser in `src/shared/http/cookies.ts`.
- **Rationale**: Express 5 sets cookies natively, and parsing one named cookie doesn't justify `cookie-parser`
  (Principle VII). Sessions are server-side, so sign-out revokes them.
- **Rejected**: `express-session` (a new runtime dependency and its own store abstraction; B-LATER-2 will pick the
  real store). Signed cookies (no secret management yet; spec 004).

## R5. Mock-only routes and the test header

- **Decision**: `POST /api/session` is mounted only when `AUTH_PROVIDER=mock`, so it is 404 otherwise. `X-Mock-User`
  is honoured only when `createApp` gets `testIdentityHeader: true`, which `server.ts` passes only for
  `NODE_ENV=test` and `test/support/test-app.ts` always passes. `MOCK_AUTH_DEFAULT_USER` is removed from `env.ts` and
  `.env.example`. The production refusal stays (`ALLOW_MOCK_AUTH`).
- **Rationale**: D3 says to keep `X-Mock-User` for tests only. A default user makes "signed out" impossible, so the
  SPA could never show its sign-in screen.
- **Rejected**: keeping the default user behind a flag. It's a second way to be anonymous-but-admin, and no client
  needs it.

## R6. Delivery status: a publisher port shaped like `DeliveryStatus`

- **Decision**: replace `PublishingRepository` (jobs) with a `Publisher` port: `status()`, `requestRebuild({ mode,
  fresh, reason, by, at })` and `requestPublish({ by, at })`, returning the state records in `data-model.md`. The
  mock is deterministic and instant:
  - a rebuild increments `requestId` and immediately sets `completionId = requestId`, `state = 'current'` and a
    `lastResult`;
  - a publish sets `intendedRevision = completionId`, then `representedRevision = intendedRevision`,
    `state = 'succeeded'` and `lastPublishAt = at`;
  - the publish state is `pending` whenever `completionId > representedRevision`, and `idle` before the first publish.

  Bucket info is `{ backend: 'mock', artifacts }`. Base URLs and `cdnEnabled: false` come from the mock's fixtures.
- **Rationale**: matches the SPA's `DeliveryStatus` field for field, keeps rebuild and publish separate, and the
  revision counters let "unpublished changes" work without a real queue. Coalescing is natural: a request while
  queued or running just raises the target revision.
- **Rejected**: keeping jobs and building `DeliveryStatus` from them. Jobs can't express `scheduled`,
  `pendingReasons` or the represented revision. A mock that simulates "running" with timers would add
  non-deterministic tests (Principle III).

## R7. Change notifications as ports

- **Decision**: the engines, languages, manifests and content-items services take an optional
  `onChange(reason: string)` dependency (default no-op). `app.ts` wires it to `publishing.scheduleRebuild(reason)`.
  For content-items it is wired to `manifests.reconcileAllDevelopment()` followed by `scheduleRebuild(reason)`. The
  reasons are the POC's wording ("item promoted", "item demoted", "version notes updated", "engine orientation
  changed", "language created/updated/deleted", "manifest created/updated/deleted", "superseded versions removed").
- **Rationale**: features never import publishing or manifests internals, and the dependency is visible at the
  composition root (Principle VII).
- **Rejected**: an event bus (module-level mutable state, an implicit graph).

## R8. All-development reconciliation

- **Decision**: `manifests` gains `reconcileAllDevelopment()`.
  1. It ensures the protected manifest exists (creating `{ type: 'other', name: 'all-development', enabled: true }`
     if missing).
  2. It derives tiles as the distinct `(engineSlug, bookSlug, langCode)` of `lang` items.
  3. For each tile it builds a `development` entry (no pin, cacheable) and keeps it only if the resolution is valid,
     every pack resolved to an item, and at least one pack is in development.
  4. It sorts by engine/book/lang, and writes only if the entries or `enabled` changed (`updatedBy: 'system'`).

  `startCms(deps)` in `app.ts` runs it once at start-up (`server.ts` awaits it before `listen`).
- **Rationale**: this is the POC's `reconcileAllDevelopmentManifest` rule, with POC "apps" (tiles) derived from lang
  items, which is how every playable tile comes into existence.
- **Rejected**: reconciling inside every manifest read (hides writes in GETs), or a separate tiles table (no POC
  behaviour needs one before uploads in spec 003).

## R9. Users ↔ tokens ↔ manifests

- **Decision**: the users service gets `onRemoved(email)`, which app.ts wires to `mcpTokens.deleteByOwner(email)`.
  Tokens are deleted before the user row, so a failure in between leaves a user with fewer tokens, never live tokens
  for a removed user. It also gets `defaultAutoAddManifest()`, wired to the all-development manifest id.
  `createUserSchema.autoAddManifest` becomes optional: an omitted value takes the default, while `null` or `""` means
  none.
- **Rationale**: the POC deletes them in one transaction. Mocks have no transactions, so the order is chosen for the
  safe failure mode. The real repository (B-LATER-1) uses a transaction behind the same ports.

## R10. Error handler coverage

- **Decision**: map body-parser errors by their `type`: `entity.too.large` → 413 `PAYLOAD_TOO_LARGE`,
  `entity.parse.failed` → 400 `MALFORMED_JSON`, `charset.unsupported` / `encoding.unsupported` → 415
  `UNSUPPORTED_MEDIA_TYPE`. Demote of a non-production item → `ConflictError` (409). Version notes are trimmed in
  the validation schema.
- **Rationale**: the baseline answered 500 for a 101 kB body, and the spec requires one envelope everywhere.

## R11. Contract check without introspecting Express internals

- **Decision**: `app.ts` declares a mount table, `{ path, access: 'public' | 'signed-in' | 'session', router }[]`,
  and builds the app from it. `access` picks the guards (`requireAuth`, `requireSession`). A test reads
  `docs/openapi.yaml` with the `yaml` package and walks the table: each router's `stack[].route` gives `path` and
  `methods` (public in Express 5's router). It asserts two things:
  - the two method + path sets are equal;
  - each operation's `security` matches the mount's `access`: `[]` for public, cookie or bearer for signed-in,
    cookie only for session.
- **Rationale**: Express 5 doesn't expose mount paths, but `route.path` and `route.methods` are stable public
  properties of `Route`. A table also documents the auth level of every resource in one place.
- **Rejected**: regex-scanning source files (fragile). Probing every documented path over HTTP (only proves one
  direction). Generating OpenAPI from Zod (a new runtime dependency plus decorators; the hand-written contract is the
  reviewable artefact D1 asks for).

## R12. `yaml` dev dependency

- **Decision**: add `yaml` (eemeli/yaml, no dependencies) as a **devDependency**, used only by the contract test.
- **Rationale**: parsing OpenAPI by regex would make SC-002 unreliable. It is dev-only, so the runtime bundle is
  unchanged. It is recorded in Complexity Tracking.

## R13. Manifest public URL

- **Decision**: `publicUrl = <publisher publicBaseUrl>/static/manifests/<id>.json`, computed in the manifests service
  from a `publicBaseUrl()` port wired to the publisher.
- **Rationale**: this is the POC's published layout (`staticPublisher.ts`: `static/manifests/<id>.json`), and the
  SPA labels it "Static URL". It does not depend on M4.
