# REST contract: Manifests in the API (#121)

To be added to `docs/openapi.yaml` (tag `game-manifests`); the contract test checks routes, security, roles and error
codes. Mount `{ path: '/api/game-manifests', access: 'signed-in' }`. Writes: `requireRole(EDITOR_ROLES)`, not
session-only (an edit token may call them over REST like other editor writes; nothing reaches apps before a signed-in
Publish, R-05). Errors use the envelope (DEVSPEC 7.1).

## New routes under `/api/game-manifests`

| Method | Path | Roles | Body / query | Success | Errors |
|---|---|---|---|---|---|
| GET | `/` | any | `?language=<code>&purpose=<p>` | 200 `{ items: GameManifestSummary[] }` | 400 |
| GET | `/:id` | any | `?include=checks` | 200 `GameManifest` | 400 bad id; 404 |
| GET | `/language/:code` | any | `?include=checks` | 200 `GameManifest` (the language manifest) | 400; 404 unknown language |
| POST | `/` | editor | `{ purpose: study\|pilot\|other, langCode, name, description? }` | 201, `Location`, `GameManifest` | 400; 404 language; 409 `LANGUAGE_RETIRED`; 422 purpose `language` |
| PATCH | `/:id` | editor | `{ name?, description?, expectedVersion? }` | 200 `GameManifest` | 400; 404; 409 `MANIFEST_CHANGED` |
| DELETE | `/:id` | editor | `?expectedVersion=` | 204 | 404; 409 `LANGUAGE_MANIFEST` (cannot delete); 409 `MANIFEST_CHANGED` |
| POST | `/:id/entries` | editor | `{ appKey, expectedVersion? }` | 201, `Location: …/entries/<appKey>`, `GameManifest` | 400; 404; 409 `ENTRY_EXISTS`, `MANIFEST_FULL` (500), `MANIFEST_CHANGED`; 422 `NO_LANGUAGE_PACK`, `NO_BOOK_PACK`, `NO_ENGINE_PACK`, `PACK_NOT_READY` |
| PATCH | `/:id/entries/:appKey` | editor | `{ enabled?, title? (string <=200 \| null), expectedVersion? }` | 200 `GameManifest` | 400; 404; 409 `MANIFEST_CHANGED` |
| PUT | `/:id/entries/:appKey/pins/:kind` | editor | `{ itemId, expectedVersion? }`; `kind` = `engine\|core\|lang` | 200 `GameManifest` | 400 (core on a two-tier game); 404; 409 `MANIFEST_CHANGED`; 422 `PIN_WRONG_SLOT`, `PACK_NOT_READY`, `UNKNOWN_VERSION` |
| DELETE | `/:id/entries/:appKey` | editor | `?expectedVersion=` | 200 `GameManifest` | 404; 409 `MANIFEST_CHANGED` |
| PUT | `/:id/order` | editor | `{ appKeys (<=500), expectedVersion? }` | 200 `GameManifest` | 400 must name each entry exactly once; 404; 409 `MANIFEST_CHANGED` |

`:id` is a UUID; `:appKey` as DEVSPEC 21.1 (max 200); `:code` a language code. A remove answers 200 with the
manifest (not 204) because the editor needs the new version number; recorded as a deliberate exception to "deletes
answer 204" for sub-resources (Complexity Tracking).

`409 MANIFEST_CHANGED` details: `{ version }` (the current version).

## Schemas (summary)

```
GameManifestSummary {
  id, purpose: 'language'|'study'|'pilot'|'other', langCode, name, description,
  version, entryCount, visibleCount, problemCount,
  createdAt, createdBy, updatedAt, updatedBy        // emails, as other REST reads
}
GameManifest extends GameManifestSummary {
  entries: GameManifestEntry[]                      // position order
  available: AvailableGame[]                        // games with a ready language pack, not in the manifest
}
GameManifestEntry {
  appKey, appId, engine, book: string|null, position, title, defaultTitle, isDefaultTitle, enabled,
  packs: [{ kind: 'engine'|'core'|'lang',
            pinned: { id, version, ready } | null,
            newest: { id, version } | null,
            newerAvailable: boolean }],
  icon: AppIcon|null, engineSettings: AppEngineSettings|null,
  problems: AppProblem[],                           // DEVSPEC 21.2 codes + 'pinned-version-missing'
  visible: boolean,
  check?: { status: 'complete'|'warnings'|'blocking'|'no-requirements'|'check-failed', message }  // include=checks
}
AvailableGame { appKey, engine, book: string|null, defaultTitle, newest: [{ kind, id, version }] }
```

## Changed routes

| Route | Change |
|---|---|
| `GET /api/languages/{code}/apps` | Same `LanguageAppList`; built from the language manifest (entries, then available games as `state: removed`). Adds optional `manifest: { id, version }` and per pack `newest`. |
| `PUT /api/languages/{code}/apps/order` | Reorders the manifest's entries (removed apps are not entries, as today they are not ordered). |
| `PUT /api/languages/{code}/apps/{appKey}/state` | `on`/`off` sets `enabled` (adds the entry, pinned to newest ready, when the app was removed); `removed` deletes the entry. |
| `PUT /api/languages/{code}/apps/{appKey}/title` | Sets the entry's title (404 when the app is not an entry). |
| `DELETE /api/languages/{code}/apps/{appKey}/override` | Entry: `enabled` true, title null, position kept; not an entry: adds it at the end. 204. |
| `DELETE /api/content-items/{id}` | New 409 `VERSION_IS_PINNED` `{ manifests: [{ id, name, langCode }] }`, checked before `VERSION_IS_LIVE`; `force=true` does not skip it. |
| `GET`/`DELETE /api/content-items/superseded` | Pinned versions are never superseded. |
| `GET /api/content-items`, `/{id}` | Optional `pinnedBy: [{ id, name, langCode }]`. |
| `POST /api/revisions`, `/{n}/rollback`, `GET /api/revisions`, `/{n}`, `/live` | Same shapes; `Revision` adds optional `manifests: [{ langCode, manifestId, version }]`. |
| `GET /api/revisions/preview` | Same shape, built from manifests; new problem code may appear; adds optional `rollbackWarning` (below). |
| `GET /api/languages/{code}/assets`, `/api/activity-library…`, `/api/home/summary` | Same shapes; the app list comes from the manifest. |

## `RevisionPreview.rollbackWarning` (FR-026, research R16)

Present only when the live revision is a rollback and at least one app's pinned packs differ from the live files:

```
rollbackWarning?: {
  code: 'REPUBLISHES_CURRENT_PINS',
  liveRevision: number, rollbackOf: number,
  message: string,              // "The live files come from a rollback to revision 12. Publishing now sends the
                                //  manifests' current pins again."
  apps: [{ langCode, appId, title,
           packs: [{ kind: 'engine'|'core'|'lang', live: { id, version } | null, pinned: { id, version } }] }],
  appsTotal: number             // apps capped at 200
}
```

Informational: `POST /api/revisions` never refuses because of it.

## Unchanged

`/api/manifests/*`, `/api/publishing/*` (old model, #45), every public route, the v2 files.
