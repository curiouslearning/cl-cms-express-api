# SPA `CmsApi` → cl-cms-express-api endpoint mapping

**Normative contract**: `cl-cms-express-api/docs/openapi.yaml` (D1). It wins if this table disagrees with it.
**SPA side**: `cl-cms-app/src/shared/api/CmsApi.ts` + `types.ts`. **Implemented by**: cl-cms-app spec
`003-http-client` (`createHttpApi`).

## Rules the HTTP client follows

- **Credentials**: `fetch(url, { credentials: 'same-origin' })` (or `'include'` across origins). The session cookie
  `cl_cms_session` is httpOnly; the SPA never reads it.
- **Errors**: every non-2xx response has `{ error: { code, message, details? } }`.
  - Throw `ApiError(error.message, status)`.
  - A **401** throws `SessionExpiredError` instead, except on `GET /api/me`, which never answers 401.
- **Bodies**: collections are bare arrays and there are no `{ items }` envelopes to unwrap. Absent values are `null`
  (no `""` normalisation needed). Extra response fields beyond the SPA's DTOs may be ignored.
- **Base URL**: in dev the Vite proxy makes it same-origin (D4).

## Mapping

| `CmsApi` method | Endpoint | Request → response mapping |
|---|---|---|
| `session.getSession()` | `GET /api/me` | `SessionInfo = { configured: provider === 'google', user: authenticated ? { email, name, picture, role } : null }` |
| `session.signOut()` | `DELETE /api/session` | 204 |
| `session.signIn` | `POST /api/session` | `provider === 'mock'` → `{ kind: 'mock', signInAs: (role) => POST { role } }`, then use the returned `Session` like `getSession`. Google (`provider === 'google'`) is F-LATER-1 / B-LATER-2 |
| `languages.list()` | `GET /api/languages` | `Language` = `{ code, displayName, displayNameNative, description }` from each item |
| `languages.listWithCounts()` | `GET /api/languages` | the same items, plus `gamesInProduction` and `gamesInDevelopment` |
| `languages.create(input)` | `POST /api/languages` | body `{ code, displayName, displayNameNative, description }` → 201 |
| `languages.update(code, input)` | `PATCH /api/languages/{code}` | body `{ displayName, displayNameNative, description }` |
| `languages.remove(code)` | `DELETE /api/languages/{code}` | 204, or 409 when packs exist |
| `content.inventory()` | `GET /api/content-items` | each item already has every `InventoryItem` field (`engineTitle`, `bookTitle`, `languageDisplayName`, `hasIcon`, …) |
| `content.engines()` | `GET /api/engines` | `Engine` fields as they are (`userType` and `createdAt` extra) |
| `content.setOrientation(slug, o)` | `PATCH /api/engines/{slug}` `{ orientation }` | return `response.orientation` |
| `content.updateNotes(id, notes)` | `PATCH /api/content-items/{id}` `{ versionNotes }` | return `response.versionNotes` (trimmed by the server) |
| `content.promote(id)` | `POST /api/content-items/{id}/promotion` | 200 `{ item, replaced }` (ignore the body) |
| `content.previewDemote(id)` | `POST /api/content-items/{id}/demotion?dryRun=true` | `cascaded.map(toContentRef)` |
| `content.demote(id)` | `POST /api/content-items/{id}/demotion` | `cascaded.map(toContentRef)`; 409 when not in production |
| `content.iconUrl(id)` | `GET /api/content-items/{id}/icon` | synchronous: `baseUrl + '/api/content-items/' + id + '/icon'`; `<img>` sends the session cookie on the same origin (spec 003) |
| `content.previewInfo(id)` | `POST /api/content-items/{id}/previews` `{ channel? }` | `PreviewInfo = { title, channel, orientation, entryUrl: baseUrl + r.entryUrl }`. Pre-flight `GET entryUrl` as before; a non-2xx is an `ApiError` (spec 003) |
| `slugs.engines()` | `GET /api/engine-slugs` | `{ slug, initialized, engine }` as they are (`engine` is `Engine \| null`) |
| `slugs.cores()` | `GET /api/core-slugs` | `{ engineSlug, slug }` from each item |
| `slugs.reserveEngine(slug)` | `POST /api/engine-slugs` `{ slug, confirmed: true }` | 201; 409 when already reserved |
| `slugs.reserveCore(engineSlug, slug)` | `POST /api/core-slugs` `{ engineSlug, slug, confirmed: true }` | 201; 400 when the engine is not initialized or not core-level; 409 when taken |
| `uploads.uploadEngine(u)` | `POST /api/content-items` multipart: `kind=engine`, `file`, `engineSlug`, `versionNotes`, and when `u.meta` is set `title`, `urlTemplate`, `hasCoreLevel` (`'true'`/`'false'`), `orientation` | return `r.item` (an `InventoryItem`). Optional `Idempotency-Key` header (spec 003) |
| `uploads.uploadCore(u)` | `POST /api/content-items` multipart: `kind=core`, `file`, `engineSlug`, `bookSlug`, `bookTitle`, `versionNotes` | return `r.item` (spec 003) |
| `uploads.uploadLanguagePack(u)` | `POST /api/content-items` multipart: `kind=lang`, `file`, `icon?`, `engineSlug`, `langCode`, `bookSlug` (omit when `null`), `versionNotes` | return `r.item`; `r.autoAddedTo` names the manifest the tile joined (spec 003) |
| `manifests.list()` | `GET /api/manifests` | `ManifestSummary` fields as they are (`langCode` is already `null` for `other`) |
| `manifests.get(id)` | `GET /api/manifests/{id}` | `ManifestDetail = { manifest: <response without resolved>, resolved: response.resolved }`; 404 when missing |
| `manifests.create(d)` | `POST /api/manifests` | body = `ManifestDraft`; response includes `resolved`, so no extra `validate` call is needed |
| `manifests.update(id, d)` | `PATCH /api/manifests/{id}` | body = full `ManifestDraft` (`langCode: null` is fine); response is split like `get` |
| `manifests.remove(id)` | `DELETE /api/manifests/{id}` | 204; 409 for the protected manifest |
| `manifests.validate(entries)` | `POST /api/manifests/validation` `{ entries }` | return `response.resolved` (drop `entry` from each if wanted) |
| `manifests.publicUrl(id)` | from `GET /api/manifests[/{id}]` | `publicUrl` field. It stays synchronous if the client caches it from the last list/get. A fallback is `delivery.publicBaseUrl + '/static/manifests/' + id + '.json'` |
| `publish.status()` | `GET /api/publishing` | `DeliveryStatus` as it is, field for field |
| `publish.changes()` | `GET /api/publishing/changes` | `StaticChanges` as it is (`manifests[].id` extra) |
| `publish.rebuild()` | `POST /api/publishing/rebuild-requests` `{ mode: 'full', fresh: true }` | 202 |
| `publish.publish()` | `POST /api/publishing/publish-requests` | 202 |
| `tokens.listOwn()` | `GET /api/mcp-tokens` | `McpToken[]` as they are |
| `tokens.listAll()` | `GET /api/mcp-tokens?scope=all` | admin only |
| `tokens.create(input)` | `POST /api/mcp-tokens` `{ name, permission }` | `CreatedToken = { token: r.token, record: <r without token> }` |
| `tokens.removeOwn(id)` | `DELETE /api/mcp-tokens/{id}` | 204 |
| `tokens.removeAny(id)` | `DELETE /api/mcp-tokens/{id}` | 204 (admins may delete any token) |
| `users.list()` | `GET /api/users` | `AllowedUser` fields as they are (`createdAt` extra) |
| `users.add(input)` | `POST /api/users` `{ email, note, role }` | 201. With `autoAddManifest` omitted, the all-development manifest is used |
| `users.update(email, patch)` | `PATCH /api/users/{email}` `{ role?, autoAddManifest? }` | send `autoAddManifest: null` to clear it |
| `users.remove(email)` | `DELETE /api/users/{email}` | 204; the user's tokens are removed too |

**Coverage**: 44 `CmsApi` members, **all 44 mapped** (39 in spec 002, plus the 5 that spec 003 added: `content.iconUrl`,
`content.previewInfo` and the 3 uploads).

`manifests.publicUrl` is synchronous on the SPA side and reads the `publicUrl` field.

## Contract changes the SPA should know about (versus the SPA's POC-based `001/contracts/cms-api.md`)

- **Paths are REST nouns**: `/api/users` instead of `/api/allowlist`, `/api/content-items` instead of
  `/api/inventory` + `/api/content/*`, and `/api/publishing/*` instead of `/api/admin/static/*`. Admin and non-admin
  share paths, separated by role.
- **Sign-in and sign-out**: `POST /api/session` and `DELETE /api/session` replace `/admin/auth/login` and
  `/admin/auth/logout` while mock auth is on.
- **`/api/me`**: it reports `provider` instead of `configured`.
- **Manifests**: updates use `PATCH`, and its response includes `resolved`.
- **Tokens**: a created token is flat (`{ …record, token }`) instead of `{ token, record }`.
