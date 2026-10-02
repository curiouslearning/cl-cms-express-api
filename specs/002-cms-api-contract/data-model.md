# Data model: CMS API contract (002)

All data stays in mock repositories (D2). Times are ISO-8601 UTC strings in responses and `Date` in records.
"Absent" values are `null` in responses (FR-015). `docs/openapi.yaml` is the normative version of every response
shape below. This file explains them and lists the **port changes**.

## 1. Credentials and sessions (new)

### `CurrentUser` (`src/shared/auth/auth.ts`, changed)
| Field | Type | Notes |
|---|---|---|
| email | string | lower-case allowlisted email |
| role | `admin` \| `user` \| `contributor` | effective role (bearer tokens are capped, see below) |
| credential | `session` \| `bearer` | **new**. The test header counts as `session` |

Effective role for a bearer token = the lower of (owner's current role, the token's role), where `edit` → `user` and
`upload` → `contributor`. Order: contributor < user < admin.

### `SessionRecord` (new port `SessionsRepository`, feature `session`)
| Field | Type | Rules |
|---|---|---|
| id | string | 32 random bytes as base64url (≥128 bits, FR-007); only ever sent in the cookie |
| email | string | allowlisted at sign-in; re-checked on every request |
| createdAt | Date | |

```ts
interface SessionsRepository {
  insert(row: SessionRecord): Promise<SessionRecord>;
  findById(id: string): Promise<SessionRecord | undefined>;
  deleteById(id: string): Promise<boolean>;
}
```
Lifecycle: created by sign-in, deleted by sign-out or by the next sign-in from the same cookie. A session whose
email is no longer allowlisted is treated as anonymous. Mock lifetime is the process lifetime (assumption).

### Response `Session` (`GET /api/me`, `POST /api/session`)
```ts
{ authenticated: boolean; provider: 'mock' | 'google';
  user: null | { email: string; name: string | null; picture: string | null; role: Role;
                 permissions: { canUpload: boolean; canEdit: boolean; canManageUsers: boolean } } }
```
Mock users have `name: null` and `picture: null`.

### Request `SignIn` (`POST /api/session`, mock only)
Exactly one of `{ email: string }` (an email address, trimmed and lower-cased) or
`{ role: 'admin' | 'user' | 'contributor' }`. A role signs in as the first allowlisted user with that role, ordered
by email. Responses: 201 `Session` + `Set-Cookie`; 400 if both or neither are given; 403 if the email isn't
allowlisted or no user has the role.

## 2. Personal access tokens (port changed)

`McpTokenRecord` is unchanged. `McpTokensRepository` **adds**:
```ts
findByHash(tokenHash: string): Promise<McpTokenRecord | undefined>;
deleteByOwner(ownerEmail: string): Promise<number>;
```
Response shapes are unchanged: `McpToken` = `{ id, ownerEmail, name, permission, last4, createdAt }`, and
`CreatedMcpToken` = `McpToken & { token }` (`crmcp_` + 48 hex characters, returned once, with
`Cache-Control: no-store`).

## 3. Users (behaviour changed, shape unchanged)

`User` = `{ email, role, note: string|null, addedBy: string|null, autoAddManifest: string|null, createdAt }`.

| Input | Change |
|---|---|
| `POST /api/users` `autoAddManifest` | **optional**. Omitted → the all-development manifest id; `null` or `""` → `null` |
| `note`, `autoAddManifest` (create/update) | `""` is accepted and stored as `null` |

`UsersService` deps add `defaultAutoAddManifest: () => Promise<string | null>`, `onRemoved: (email) => Promise<void>`
and `findAllowlisted` (exported for the auth strategies).

## 4. Engines and slugs (shape changed)

- `Engine` is unchanged: `{ slug, title, urlTemplate, userType, hasCoreLevel, orientation, createdAt }`.
- `Core` is unchanged.
- `ReservedEngine` (the `GET /api/engine-slugs` item) is **changed**: it adds `engine: Engine | null`, so it is
  `{ slug, initialized, createdBy, createdAt, engine }`.
- `CoreSlugReservation` is `{ engineSlug, slug, createdBy, createdAt }`. It is now served by `GET /api/core-slugs`
  (`?engineSlug=` optional) and created by `POST /api/core-slugs` `{ engineSlug, slug, confirmed: true }`.

Port change: `findCoreSlugReservations(engineSlug?: string)`, where the parameter becomes optional.

## 5. Languages (unchanged)

`Language` = `{ code, tagId, displayName, displayNameNative, languageInEnglishName, description, createdAt,
gamesInProduction, gamesInDevelopment }`.

## 6. Content items (behaviour changed)

`ContentItem` is unchanged: `{ id, kind, engineSlug, engineTitle, engineHasCoreLevel, bookSlug|null, bookTitle|null,
langCode|null, languageDisplayName|null, version, versionNotes, status, size, filename, hasIcon, uploadedBy|null,
promotedBy|null, promotedAt|null, createdAt }`.

- `versionNotes` is trimmed on save (max 2000 characters after trimming).
- Demoting a non-production item → **409** (the baseline answered 400).
- `PromotionResult` `{ item, replaced|null }`, `DemotionResult` `{ dryRun, item, cascaded[] }` and
  `SupersededReport` `{ scanned, freedBytes, items[] }` are unchanged.

## 7. Manifests (shape changed)

- `ManifestEntry`: `bookSlug` becomes `string | null` in responses. Inputs accept `""` or `null`, and records keep
  `""`. `userType` stays free text (`string | null`, non-empty when set), matching the POC's unconstrained
  column so that legacy data still validates. The known values `child` | `parent` | `both` are documented, not
  enforced (orchestrator decision 2026-10-02).
- `ManifestSummary` adds `publicUrl: string` (`<publicBaseUrl>/static/manifests/<id>.json`), and `langCode` becomes
  `string | null` (`null` for `other`). It is otherwise unchanged: `{ id, type, name, langCode, displayName,
  displayNameNative, description, enabled, devOnly, protected, entryCount, devEntryCount, brokenEntryCount,
  publicUrl, updatedBy, updatedAt, createdAt }`.
- `Manifest` is `ManifestSummary & { entries, resolved }`, where `resolved[i]` is
  `{ entry, valid, development, problems[], title, packs[] }` and a pack is
  `{ name, itemId, version, size, status }`.
- `ManifestValidation` `{ resolved, brokenCount, devCount }` is unchanged.

`ManifestsService` **adds**:
- `reconcileAllDevelopment(): Promise<{ changed: boolean; entryCount: number }>` (research R8);
- `allDevelopmentId(): Promise<string>`.

Its deps add `onChange(reason)` and `publicBaseUrl(): Promise<string>`.

## 8. Publishing (port replaced)

### Records (`publishing.repository.ts`, replacing the job records)
```ts
interface BucketInfo { backend: string; artifacts: number }
interface RebuildSummary { ok: boolean; written: number; skipped: number; deleted: number; total: number; ms: number; errors: string[] }
interface PublishSummary { ok: boolean; copied: number; upToDate: number; deleted: number; total: number; ms: number;
  error: string | null; cdnInvalidated: number | null; cdnError: string | null }
interface RebuildStateRecord { state: 'idle'|'current'|'queued'|'running'|'failed'; running: boolean; scheduled: boolean;
  mode: 'full'|'targeted'|null; phase: string|null; currentItem: string|null; pendingReasons: string[];
  requestId: number; completionId: number; startedAt: Date|null; finishedAt: Date|null; error: string|null;
  lastResult: RebuildSummary|null }
interface PublishStateRecord { state: 'idle'|'pending'|'running'|'succeeded'|'failed'; running: boolean;
  intendedRevision: number; representedRevision: number; runningRevision: number|null;
  startedAt: Date|null; finishedAt: Date|null; failedAt: Date|null; error: string|null; lastResult: PublishSummary|null }
interface DeliveryRecord { cms: BucketInfo; public: BucketInfo; baseUrl: string; publicBaseUrl: string; cdnEnabled: boolean;
  lastPublishAt: Date|null; rebuild: RebuildStateRecord; publish: PublishStateRecord }

interface PublishingRepository {           // the publisher port
  delivery(): Promise<DeliveryRecord>;
  requestRebuild(r: { mode: 'full'|'targeted'; fresh: boolean; reason: string; requestedBy: string; at: Date }): Promise<RebuildStateRecord>;
  requestPublish(r: { requestedBy: string; at: Date }): Promise<PublishStateRecord>;
}
```

### Response `DeliveryStatus` (`GET /api/publishing`)
This is `DeliveryRecord` with ISO times plus `daysSincePublish: number | null` (whole days, rounded down, computed by
the service from an injected clock). The fields match the SPA's `DeliveryStatus` exactly.

### Mock state machine (deterministic, instant)
| Event | Rebuild state | Publish state |
|---|---|---|
| start (fixtures) | `current`, requestId = completionId = 1 | `succeeded`, intended = represented = 1, lastPublishAt = fixture |
| rebuild requested (manual or scheduled) | requestId+1 → completionId = requestId, `current`, lastResult ok | `pending` if completionId > represented |
| publish requested | — | intended = completionId → represented = intended, `succeeded`, lastPublishAt = at |
| never published (empty seed) | `idle` | `idle`, lastPublishAt `null` |

Requests: `POST /api/publishing/rebuild-requests` `{ mode?: 'full'|'targeted' = 'full', fresh?: boolean = true }` →
202 `RebuildState`. `POST /api/publishing/publish-requests` (no body) → 202 `PublishState`. Both set
`Location: /api/publishing`. The service's `scheduleRebuild(reason)` (used by other features) calls
`requestRebuild({ mode: 'targeted', fresh: false, reason, requestedBy: 'system' })`.

### `ChangeReport` (`GET /api/publishing/changes`)
Unchanged, except that `manifests[].langCode` becomes `string | null`.
`{ since: string|null, changes: null | { uploaded[], promoted[], demoted[], manifests[], languages[] } }`.

## 9. Error envelope (shape unchanged; coverage extended)

`{ "error": { "code": string, "message": string, "details"?: unknown } }`

| Status | code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` (with `details` = issues) | input fails its schema |
| 400 | `MALFORMED_JSON` | body is not valid JSON |
| 400 | `BAD_REQUEST` | a business rule about the input |
| 401 | `UNAUTHENTICATED` | no credential, or an invalid credential |
| 403 | `FORBIDDEN` | role too low, or a bearer credential on a session-only route |
| 404 | `NOT_FOUND` | unknown resource or route |
| 409 | `CONFLICT` | state conflict (already exists, protected, not in production, language in use) |
| 413 | `PAYLOAD_TOO_LARGE` | **new**: JSON body over 100 kB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | **new**: unsupported body charset or encoding |
| 500 | `INTERNAL_ERROR` | anything unexpected (logged, never detailed) |
