# Feature Specification: CMS API contract

**Feature Branch**: `002-cms-api-contract`

**Created**: 2026-10-02

**Status**: Draft

**Input**: User description: "Publish the REST contract both cl-cms-express-api and cl-cms-app follow (decision D1) as
`docs/openapi.yaml`, and close the admin gaps against the POC and the SPA's `CmsApi`: inventory view, language counts,
engine orientation, manifest resolution and counts plus the protected all-development manifest, user auto-add manifest
and token clean-up on user removal, publishing status/changes/rebuild/publish matching the SPA's `DeliveryStatus`
(rebuild is not publish), mock sessions over HTTP (D3), one error envelope everywhere, and the POC security fixes
(token creation and admin routes need a session; promote/demote return proper 4xx). Mock data only (D2). Uploads,
assets and preview are spec 003; hardening and env files are spec 004."

## Context

The pre-Spec Kit baseline (commit `168ad31`) already serves most CMS resources from mock repositories. This spec
defines the contract that both projects follow and the behaviour still missing or wrong against the POC
(`docs/poc-cms-inventory.md` in the workspace root) and the SPA's needs (`cl-cms-app/src/shared/api/CmsApi.ts`,
`types.ts`). Where the POC and this spec disagree on paths or shapes, this spec decides; the POC decides behaviour
rules unless a rule below says otherwise.

Roles: **admin** (everything), **editor** = admin or `user` role (everything except user and token administration),
**contributor** (uploads and slug reservation; read-only elsewhere). "Signed in" means a valid session **or** a valid
personal access token (bearer) unless a requirement says "session only".

## Clarifications

### Session 2026-10-02

Settled by the implementing agent from `docs/poc-cms-inventory.md`, the SPA contract and decisions D1–D4, as the
orchestrator delegated. None of them was a product decision that needed escalating.

- Q: What happens when a client signs in while it already has a session? → A: A new session is issued and the
  previous one is invalidated server-side.
- Q: How are cookie-authenticated writes protected against cross-site request forgery? → A: `SameSite=Lax` cookies
  (D4: same origin in dev) plus the CORS origin allowlist; no CSRF token in this spec. Revisit with M1 if production
  uses separate origins (`SameSite=None`).
- Q: What does the mock sign-in do when the body has both an email and a role, or neither? → A: 400 validation error;
  exactly one is required.
- Q: How are concurrent edits to the same manifest resolved? → A: Last write wins; `updatedAt`/`updatedBy` show who
  saved last. No version preconditions in this spec.
- Q: Are collections wrapped in an envelope such as `{ items }`? → A: No. Collections are bare JSON arrays, and only
  errors use an envelope (FR-016). The SPA's HTTP client maps them directly.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sign in and out of the CMS in development (Priority: P1)

A developer runs the CMS frontend against this API with mock authentication. The sign-in screen asks the API who is
signed in, shows a role/user picker because the API reports the mock provider, signs in as an allowlisted user, works
in the CMS with a browser session, and signs out.

**Why this priority**: without an HTTP session the SPA cannot talk to the API at all (D3); every other story is only
reachable through it.

**Independent Test**: with mock auth, ask who is signed in (anonymous), sign in as an allowlisted email, call a
protected resource with only the session cookie, sign out, and confirm the protected resource now answers 401.

**Acceptance Scenarios**:

1. **Given** no session, **When** the client asks who is signed in, **Then** the answer is 200 with
   `authenticated: false`, `provider: "mock"` and `user: null`.
2. **Given** mock auth, **When** the client signs in with an allowlisted email, **Then** the answer is 201, an
   httpOnly `SameSite=Lax` session cookie is set, and the body describes the signed-in user (email, role, name and
   picture `null`, permissions).
3. **Given** mock auth, **When** the client signs in with a role instead of an email, **Then** it is signed in as the
   first allowlisted user (by email order) holding that role.
4. **Given** a signed-in session, **When** the client calls a protected resource with only the cookie, **Then** the
   request succeeds with that user's role.
5. **Given** a signed-in session, **When** the client signs out, **Then** the answer is 204, the cookie is cleared,
   and the old cookie value no longer authenticates.
6. **Given** an email that is not on the allowlist (or a role nobody holds), **When** the client signs in, **Then**
   the answer is 403 in the error envelope and no cookie is set.
7. **Given** a signed-in user who is then removed from the allowlist, **When** their session is used again,
   **Then** the answer is 401; **and when** their role is changed, the next request uses the new role.
8. **Given** the server is not using mock auth, **When** a client tries the mock sign-in, **Then** the answer is 404.
9. **Given** the server runs outside the test environment, **When** a request carries the test identity header
   (`X-Mock-User`), **Then** the header is ignored.

---

### User Story 2 - Personal access tokens cannot escalate (Priority: P1)

An MCP client or script uses a personal access token as a bearer credential to read and change CMS content within the
token's permission. It must never be able to create more tokens, manage tokens or users, or act above its owner's
current role.

**Why this priority**: the POC let a bearer token mint new tokens; this must not come back (security gap list).

**Independent Test**: create an `edit` token for an editor, use it to read inventory and promote an item (allowed),
then use it to create a token, list tokens and list users (each refused).

**Acceptance Scenarios**:

1. **Given** an `edit` token owned by an editor, **When** it is sent as a bearer credential to a content route,
   **Then** the request acts as role `user`.
2. **Given** an `upload` token, **When** it is used, **Then** the request acts as `contributor`, whatever the owner's
   role.
3. **Given** an `edit` token whose owner is now a contributor, **When** it is used, **Then** it acts as `contributor`
   (a token never exceeds its owner's current role).
4. **Given** any valid token, **When** it is used on token management (list, create, delete) or user management,
   **Then** the answer is 403 "requires a signed-in session".
5. **Given** an unknown, malformed or deleted token, **When** it is used, **Then** the answer is 401.
6. **Given** a user with tokens, **When** an admin removes that user, **Then** all of that user's tokens are removed
   with them and stop working immediately.

---

### User Story 3 - One documented, consistent contract (Priority: P1)

The frontend developer builds the SPA's HTTP client from one published contract document. Every endpoint, its
request and response shapes, its required role and the error format are in that document, and every SPA `CmsApi`
capability in scope maps to exactly one endpoint.

**Why this priority**: D1. The SPA's HTTP client (cl-cms-app spec 003) is blocked until this contract exists.

**Independent Test**: compare the contract's path list against the routes the server actually mounts, and walk the
SPA mapping table method by method.

**Acceptance Scenarios**:

1. **Given** the contract document, **When** it is compared with the server's routes, **Then** every mounted
   method + path is documented and every documented method + path is mounted.
2. **Given** any failing request (validation, malformed or oversized body, unauthenticated, forbidden, not found,
   conflict, unknown route, unexpected error), **When** the client reads the body, **Then** it is
   `{ "error": { "code", "message", "details?" } }` with a matching status, and no stack trace or internal detail.
3. **Given** any response, **When** a field does not apply (no book, no language, no note, no auto-add manifest),
   **Then** its value is `null`, never `""`; requests accept either `null` or `""` for those fields.
4. **Given** the SPA mapping table, **When** each in-scope `CmsApi` method is looked up, **Then** it names one
   endpoint and the response fields the method needs.

---

### User Story 4 - See and drive content delivery (Priority: P2)

An editor opens the delivery banner: it shows when content was last published, whether the CMS bucket is current,
whether there are unpublished changes, and what changed since the last publish. The editor can request a rebuild of
the CMS bucket and, separately, a publish to the public bucket.

**Why this priority**: the SPA's delivery banner and publish screen need the full `DeliveryStatus`; the baseline
only has a job list and treats a second request as a conflict.

**Independent Test**: read the status, make an editorial change, read the status again (rebuild ran, publish now
pending), publish, and read the status again (published, no pending changes).

**Acceptance Scenarios**:

1. **Given** any signed-in role, **When** it reads the delivery status, **Then** it receives the CMS and public
   bucket info (backend, artifact count), both base URLs, whether a CDN is enabled, the last publish time, whole days
   since that publish, the rebuild state and the publish state, with the fields of the SPA's `DeliveryStatus`.
2. **Given** an editor, **When** it requests a rebuild, **Then** the answer is 202 with the rebuild state; **and
   when** it requests a publish, **Then** the answer is 202 with the publish state. These are two separate actions.
3. **Given** a rebuild or publish is already queued or running, **When** another is requested, **Then** the request
   is accepted (202) and folded into the pending work instead of being refused.
4. **Given** a contributor, **When** it requests a rebuild or publish, **Then** the answer is 403.
5. **Given** an editorial change (engine orientation, language create/update/delete, manifest create/update/delete,
   version notes, promote, demote, superseded clean-up), **When** it succeeds, **Then** a rebuild is scheduled with a
   human-readable reason, and the publish state reports unpublished changes until the next publish.
6. **Given** a previous publish, **When** the change report is read, **Then** it lists uploads, promotions,
   demotions, manifest changes and new languages since that publish; **given** no publish ever, **Then** `since`
   and `changes` are both `null`.

---

### User Story 5 - Manage inventory and content lifecycle (Priority: P2)

An editor browses the inventory with readable titles and icon flags, edits version notes, promotes a version to
production (replacing the previous one), previews and performs a demotion with its cascade, and sets an engine's
orientation.

**Why this priority**: the inventory screen is the CMS's main screen; the baseline is close but returns a 400 for a
state conflict and does not trim notes.

**Independent Test**: list inventory, promote a development item, preview-demote and demote an engine, and check
each response and status code.

**Acceptance Scenarios**:

1. **Given** any signed-in role, **When** it lists inventory, **Then** every item carries engine, book and language
   display titles, `hasIcon`, status, version, size, notes and creation time, newest first, and can be filtered by
   kind, status, engine and language.
2. **Given** an editor, **When** it saves version notes with surrounding spaces, **Then** the stored and returned
   notes are trimmed.
3. **Given** a development item, **When** an editor promotes it, **Then** it becomes production and the previous
   production version of the same logical item (if any) returns to development and is reported as `replaced`;
   promoting an item already in production changes nothing and succeeds.
4. **Given** a production engine with production cores and language packs, **When** an editor asks for a dry-run
   demotion, **Then** the dependants are listed and nothing changes; **when** it demotes for real, **Then** the
   engine and those dependants return to development.
5. **Given** an item that is not in production, **When** an editor demotes it, **Then** the answer is 409; **given**
   an unknown item id, **Then** promote and demote answer 404; **given** a malformed id, **Then** 400. Never 500.
6. **Given** an editor, **When** it sets an engine's orientation to portrait, landscape or auto, **Then** the engine
   is returned with the new orientation; a contributor gets 403.

---

### User Story 6 - Curate manifests with live resolution (Priority: P2)

An editor lists manifests with entry, development and broken counts, opens a manifest to see each entry resolved
against live inventory, checks unsaved entries, and copies the manifest's public URL. The protected
`all-development` manifest always exists and lists exactly the playable tiles that have something in development.

**Why this priority**: the manifest editor depends on resolution and counts; the all-development manifest is the
default auto-add target and must stay correct as content moves between channels.

**Independent Test**: promote the last development pack of a tile and confirm it leaves the all-development manifest;
demote it and confirm it returns; confirm editing or deleting that manifest is refused.

**Acceptance Scenarios**:

1. **Given** any signed-in role, **When** it lists manifests, **Then** each summary has type, name, language,
   enabled, dev-only, protected, entry count, development-entry count, broken-entry count, last update (time and
   user) and its public URL.
2. **Given** a manifest, **When** it is opened, **Then** the response includes its entries and, index-aligned, each
   entry's resolution (valid, development, problems, title, resolved packs).
3. **Given** unsaved entries, **When** they are validated, **Then** the resolutions plus broken and development
   counts are returned and nothing is stored.
4. **Given** the protected all-development manifest, **When** an editor tries to edit or delete it, **Then** the
   answer is 409; **when** a content item is promoted, demoted or cleaned up, **Then** that manifest is reconciled to
   list exactly the tiles whose development stack is valid, complete and has at least one pack in development.
5. **Given** the server starts with no all-development manifest in its data, **When** it finishes starting, **Then**
   the manifest exists and is reconciled.
6. **Given** a manifest that is some users' auto-add target, **When** it is deleted, **Then** those users are moved
   to the all-development manifest.
7. **Given** a second language manifest for a language that already has one, **When** it is created, **Then** the
   answer is 409.

---

### User Story 7 - Administer users and reserve slugs (Priority: P3)

An admin adds an allowlisted user (who gets the all-development manifest as their auto-add target unless told
otherwise), changes their role or auto-add target, and removes them. Any signed-in user reserves permanent engine and
core slugs and sees which engines are initialized.

**Why this priority**: the shapes mostly exist; the gaps are the auto-add default and the slug list shapes the SPA
needs.

**Independent Test**: add a user without an auto-add manifest and check it defaults; clear it and check it is
`null`; list reserved engines and all core slugs.

**Acceptance Scenarios**:

1. **Given** an admin, **When** it adds a user without naming an auto-add manifest, **Then** the user's auto-add
   manifest is the all-development manifest; **when** it names `null` (or `""`), **Then** the user has none.
2. **Given** an admin, **When** it sets a user's auto-add manifest to an id that does not exist, **Then** the answer
   is 400.
3. **Given** an admin, **When** it demotes or removes itself, **Then** the answer is 400.
4. **Given** a non-admin, **When** it calls any user-management route, **Then** the answer is 403.
5. **Given** any signed-in role, **When** it lists reserved engine slugs, **Then** each has the slug, whether it is
   initialized, who reserved it and when, and the engine's details (or `null` before its first upload).
6. **Given** any signed-in role, **When** it lists core slugs, **Then** it gets every reserved core slug across
   engines, optionally filtered by engine; **when** it reserves one, **Then** it must confirm permanence and the
   engine must be initialized and use a core level (400 otherwise, 409 if already reserved).

---

### Edge Cases

- Both a session cookie and a bearer token are sent: the bearer credential decides (the request counts as bearer, so
  session-only routes refuse it).
- A session cookie that is unknown, expired by sign-out, or tampered with: treated as anonymous (401 on protected
  routes; `authenticated: false` on "who am I").
- Sign-out without a session: still 204 and the cookie is cleared (idempotent).
- Sign-in while already signed in: the previous session is invalidated and a new one is issued.
- Mock sign-in with both an email and a role, or neither: 400 validation error.
- Two editors save the same manifest: the last save wins.
- A JSON body over 100 kB: 413 in the error envelope (the baseline answered 500).
- A request for a path under `/api` that belongs to no resource: 404 in the error envelope, whether or not the caller
  is signed in. An unknown sub-path of a protected resource answers 401 to anonymous callers, so the API does not
  reveal which sub-paths exist.
- Deleting the all-development manifest is refused, so a fallback auto-add target always exists.
- A rebuild request during a running rebuild: accepted and coalesced; the state reports it as scheduled.
- Promote of a lang pack whose engine has no production version: allowed (the POC allows it); resolution reports the
  broken production stack instead.

## Requirements *(mandatory)*

### Functional Requirements

**Sessions and identity**

- **FR-001**: The system MUST answer "who am I" for anyone, signed in or not, with `authenticated`, `provider`
  (`mock` or `google`) and `user` (`null` when signed out; otherwise email, name, picture, role and permissions).
- **FR-002**: With mock authentication, the system MUST offer a sign-in that accepts exactly one of an allowlisted
  email or a role, sets an httpOnly, `SameSite=Lax`, path-wide session cookie (also `Secure` in production), and
  returns the same body as "who am I".
- **FR-003**: The system MUST offer sign-out that invalidates the session server-side and clears the cookie, and
  answers 204 even when there is no session.
- **FR-004**: The system MUST resolve the user's allowlist entry and role on every request, so removal takes effect
  on the next request and role changes apply immediately.
- **FR-005**: The mock sign-in MUST NOT exist (404) unless mock authentication is configured, and production MUST
  keep refusing to start with mock authentication unless it is explicitly allowed.
- **FR-006**: The test identity header MUST only be honoured in the test environment. The baseline's "default mock
  user" (everyone is signed in as an admin without signing in) MUST be removed, so anonymous requests are possible.
- **FR-007**: Session identifiers MUST be unguessable (at least 128 bits of randomness) and MUST never appear in
  response bodies.

**Bearer tokens**

- **FR-008**: The system MUST accept a personal access token as a bearer credential on signed-in routes, acting as
  role `user` for `edit` tokens and `contributor` for `upload` tokens, capped at the owner's current role.
- **FR-009**: Token management (list, create, delete) and user management MUST require a session; a bearer
  credential MUST get 403.
- **FR-010**: An unknown, malformed or deleted token, or a token whose owner is no longer allowlisted, MUST get 401.
- **FR-011**: Removing a user MUST remove all of that user's tokens in the same operation.

**Contract and errors**

- **FR-012**: The system MUST publish `docs/openapi.yaml` (OpenAPI 3.1) describing every mounted method and path, its
  parameters, request body, success responses, error responses, and required credential and role.
- **FR-013**: An automated check MUST fail when the server mounts a method + path that the contract does not
  document, or the contract documents one the server does not mount.
- **FR-014**: Every error response MUST use the envelope `{ "error": { "code", "message", "details?" } }`, including
  oversized bodies (413 `PAYLOAD_TOO_LARGE`), and MUST NOT include stack traces or internal details.
- **FR-015**: Responses MUST use `null` for fields that do not apply (`bookSlug`, `langCode`, `note`,
  `autoAddManifest`, a manifest's `langCode` and an entry's `bookSlug`); requests MUST accept `null` or `""` there.
- **FR-016**: Collections MUST be returned as JSON arrays; creates of CMS resources MUST answer 201 with a
  `Location` header; deletes 204 with no body; accepted background work 202. (The `learners` template keeps its
  baseline behaviour until M6 is decided.)
- **FR-017**: The spec folder MUST contain a table mapping every SPA `CmsApi` method to its endpoint (or to the
  spec that will provide it).

**Publishing**

- **FR-018**: The delivery status MUST provide every field of the SPA's `DeliveryStatus`: CMS and public bucket
  (backend, artifact count), base URL, public base URL, CDN enabled, last publish time, days since publish, rebuild
  state and publish state (with their state names, revision counters, times, error and last result).
- **FR-019**: Rebuild and publish MUST be separate editor-only actions answering 202; a request while the same kind of
  work is queued or running MUST be accepted and coalesced, never refused.
- **FR-020**: Successful editorial changes (listed in User Story 4, scenario 5) MUST schedule a rebuild with a reason;
  the publish state MUST show pending changes whenever the CMS revision is ahead of the published one.
- **FR-021**: The change report MUST list uploads, promotions, demotions, manifest changes and new languages since the
  last publish, or `null`s if nothing was ever published.

**Content, manifests, users, slugs**

- **FR-022**: Inventory items MUST carry engine, book and language titles and `hasIcon`; version notes MUST be trimmed
  on save.
- **FR-023**: Promote and demote MUST answer 404 for an unknown item, 409 for demoting a non-production item, 400 for
  a malformed id, and never 500 for these cases.
- **FR-024**: Manifest summaries and details MUST include entry/development/broken counts, the protected flag and the
  public URL of the published manifest document; details MUST include index-aligned resolutions.
- **FR-025**: The all-development manifest MUST exist after start-up and MUST be reconciled after start-up and after
  every promote, demote and superseded clean-up; editing or deleting it MUST answer 409.
- **FR-026**: New users MUST default to the all-development manifest as their auto-add target unless the request
  sets one or sets `null`.
- **FR-027**: Reserved engine slugs MUST include the engine's details (or `null` before its first upload); core slugs
  MUST be listable across all engines with an optional engine filter.
- **FR-028**: Everything MUST stay behind the existing repository/port interfaces with mock implementations (D2), so
  real implementations can replace them per feature.

### Key Entities

- **Session**: a signed-in browser identity: opaque id (cookie), user email, created time. Mock-backed in this spec.
- **Credential**: how a request authenticated: `session` or `bearer` (with token permission). Drives session-only
  rules.
- **Delivery state**: CMS rebuild state and public publish state with revision counters (requested, completed,
  intended, represented), times, errors and last results; bucket info and base URLs.
- **Allowlisted user**: email, role, note, added by, auto-add manifest.
- **Personal access token** (the API paths call it an MCP token, `/api/mcp-tokens`): owner, name, permission
  (`upload`/`edit`), last four characters, hash.
- **Manifest** and **resolved entry**: as in the baseline, plus the protected flag and public URL.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of the SPA's in-scope `CmsApi` methods (all except uploads, icon URL and preview) map to exactly one
  documented endpoint that returns every field the method needs.
- **SC-002**: The automated contract check reports 0 undocumented routes and 0 documented-but-missing routes.
- **SC-003**: Across the scenario suite, 100% of error responses use the single error envelope, and no promote or
  demote failure returns a 5xx.
- **SC-004**: 0 token-management or user-management requests succeed with a bearer credential.
- **SC-005**: A developer can sign in, use a protected screen and sign out against the running API in under one
  minute using only the documented endpoints.
- **SC-006**: Typecheck, lint, tests (coverage at or above 80%) and build pass at every task commit.

## Assumptions

- Mock sessions live in memory: they end on sign-out or server restart and have no idle or absolute timeout yet.
  Real lifetimes (12 h idle / 7 d absolute), tombstones and Google OAuth are B-LATER-2.
- Mock sign-in by role is a development convenience so the SPA's role picker (`signInAs(role)`) maps one to one.
- The POC accepted personal access tokens on the REST routes; this spec keeps that (with the session-only rule), even
  though whether the MCP server itself moves is open question M5.
- The mock publisher finishes rebuilds and publishes immediately and deterministically; it reports backend `mock`
  and fixed base URLs. Real buckets, CDN and a durable queue are B-LATER-3/4.
- The manifest public URL is `<public base URL>/static/manifests/<id>.json`, the POC's published layout; it does not
  depend on M4 (device routes on the API).
- An engine's or manifest entry's `userType` is free text, like the POC's column. `child`, `parent` and `both` are
  the known values but are not enforced, so legacy data stays valid when the real database is wired up
  (orchestrator decision, 2026-10-02).
- `/api/learners` stays as the template feature and is documented as such until M6 is decided.
- Out of scope: uploads, icons, preview, upload auto-add (spec 003); env files, request logging, rate limiting,
  `/health/live` + `/health/ready`, CORS method/header lists, Dockerfile (spec 004); device-facing routes (M4); MCP
  server and coach summaries (M5).
