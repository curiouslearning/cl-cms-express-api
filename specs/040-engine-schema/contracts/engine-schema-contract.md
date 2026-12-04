# Contract: One gameplay data schema per engine

The machine-readable contract is `docs/openapi.yaml`; this page is the summary the spec and tasks refer to.

## 1. App link (`/api/apps`, admin)

`POST /api/apps` body: `{ name, url, definition?, schema? (deprecated), engineSlug? }`.

`PATCH /api/apps/{id}` body: `{ name?, url?, schema? (deprecated), engineSlug?: string | null }`.

| Case | Answer |
|---|---|
| `engineSlug` is a free, initialized engine | 201 / 200, the app with `engineSlug` |
| `engineSlug: null` (patch) | 200, unlinked |
| The app's own engine again (patch) | 200, unchanged |
| Another app has the engine | 409 `ENGINE_ALREADY_LINKED`, `details: { engineSlug, appId, appName }`; nothing changes |
| Unknown or reserved-only engine | 400 `VALIDATION_ERROR`, `details: [{ path: ["engineSlug"], message: "Unknown engine \"<slug>\"" }]` |
| Not a string, empty after trim, over 64 characters, `null` on create | 400 `VALIDATION_ERROR` |
| Editor or contributor | 403 (unchanged) |

Order of checks in a patch: app exists (404) → engine known (400) → engine free (409) → name free (409, as today) →
deprecated schema import → write.

Every app response (`GET /api/apps`, `GET /api/apps/{id}`, create, patch, reload) carries `engineSlug: string | null`.

## 2. Engine schema (`GET /api/engines/{slug}/schema`, any signed-in role)

```json
{
  "engineSlug": "ftm",
  "app": { "id": "40000000-…", "name": "Feed The Monster", "schemaStatus": "current", "schemaRevision": 1, "latestSchemaRevision": 1 },
  "schema": { "…": "the SchemaVersion of GET /api/apps/{id}/schema" }
}
```

| Case | Answer |
|---|---|
| Linked app with an active version | 200 as above |
| No linked app | 200 `{ engineSlug, app: null, schema: null }` |
| Linked app without a version | 200 with `app` (`schemaStatus: needs-import`, revisions null) and `schema: null` |
| Unknown engine | 404 `NOT_FOUND` |
| No credential | 401 |

## 3. MCP

`apps_list`: each app carries `engineSlug` (string or null). No new tool.

## 4. Unchanged

Schema versions, activation, readiness, check, import, contents, content versions, the public document endpoint, the
start-up sync, requirements (spec 030), the other MCP tools.
