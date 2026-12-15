# Contract: Origin check on signed-in changes

Applies to `POST`, `PUT`, `PATCH`, `DELETE` under `signed-in` and `session` mounts, when the caller is recognised by
the session cookie and the request carries `Origin`.

| `Origin` | Result |
|---|---|
| absent | not checked |
| host equals the request's `Host` | allowed |
| the `PUBLIC_API_BASE` origin | allowed |
| in `CORS_ORIGINS`; or localhost / 127.0.0.1 outside production | allowed |
| anything else, `null`, unparsable | `403 { "error": { "code": "FORBIDDEN", "message": "This change must come from the CMS's own site" } }` |

Bearer-token calls and reads are never refused by this check. `docs/openapi.yaml` gains no new operation; the
existing `403` responses cover the refusal.
