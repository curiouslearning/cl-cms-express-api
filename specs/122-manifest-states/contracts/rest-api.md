# REST contract: Manifest states (#122)

Mount `/api/game-manifests` (signed-in). New and changed operations only.

## `POST /:id/promotion` — Development → QA

- Session only (`requireSession()`, before the role): a bearer token is 403 `FORBIDDEN`. Roles `admin`, `user`.
- Body: `{}` or `{ "expectedVersion": <int ≥ 1> }` (strict).
- 200: the manifest (`GameManifest`) with `"state": "qa"`; the version does not change.
- 404 unknown id; 409 `MANIFEST_CHANGED` (`details.version`), `MANIFEST_NOT_IN_DEVELOPMENT` (`details.state`),
  `CROSS_CHECK_FAILED` (`details.games: [{ appKey, status, message }]`); 422 `NOTHING_TO_PROMOTE`; 503
  `SERVICE_UNAVAILABLE` (the QA location could not be written; nothing changed).

## `POST /:id/demotion` — QA → Development ("move back")

- Session only; `admin`, `user`; same body.
- 200: the manifest with `"state": "development"`.
- 404; 409 `MANIFEST_CHANGED`, `MANIFEST_NOT_IN_QA` (`details.state`); 503 `SERVICE_UNAVAILABLE`.

## Changed

- `GameManifestSummary` (and `GameManifest`): `state` (`development` | `qa` | `production`), required.
- `GET /?state=` filters (with `language` and `purpose`).
- Every write (`PATCH /:id`, `DELETE /:id`, the entries, pins and order routes) and the Apps tab writes
  (`/api/languages/:code/apps…`): 409 `MANIFEST_IN_QA` when the manifest is in QA.
- `POST /` answers the new manifest in `development`.
- `/api/revisions/preview`: `changes[].reason` gains `manifest-in-development`. Publish writes only languages whose
  language manifest is in QA or Production.
