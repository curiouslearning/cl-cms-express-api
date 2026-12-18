# Contract: the answers that change

Only these change in `docs/openapi.yaml`; every other operation and shape stays as it is.

## `POST /api/session`

| Provider | Before | After |
|---|---|---|
| Mock | 201, `Location: /api/me`, `Set-Cookie`, `Session` | the same |
| Firebase | 200, `Set-Cookie`, `Session`, no `Location` | 201, `Location: /api/me`, `Set-Cookie`, `Session` |

- openapi: one `201` answer for both providers (with the `Location` header); the `200` answer goes; the description says
  both answer 201.
- Errors are unchanged: 400 (a body of the other provider's shape, validation), 401 (Firebase token rejected), 403 (not
  on the allowlist, or no allowlisted user with the role), 429 (rate limit), 503 (Google's keys unavailable).

## `App.schemaFetchedAt`

- Before: set only when an app's first version is saved by the deprecated reload (or kept by the start-up sync).
- After: the time the version in force was fetched from the app's URL (its save time), null when that version was
  uploaded or built. Set on the first version and on every activation.
- openapi `App.schemaFetchedAt` description: "When the schema in force was fetched from the app (the save time of a
  version imported from the app's URL); null when it was uploaded or built in the CMS." (wording settled in T002)
- openapi `reloadAppSchema` description: "…It is not activated, unless it is the app's first version. An unchanged
  schema saves nothing." with a sentence that the fetch time follows the version in force.

## Library keys

No route changes. A new asset's `key` may be one code point shorter than before when its text's cut lands after a
space: `en.sentence.…-garden` instead of `en.sentence.…-garden-`.
