# Session API (spec 012) — for cl-cms-app

Error envelope everywhere: `{ "error": { "code": string, "message": string, "details"?: unknown } }`.

## `GET /api/me` (public, never 401)

The who-am-I endpoint (unchanged path; there is no `GET /api/session`).

```jsonc
{
  "authenticated": boolean,
  "provider": "mock" | "firebase",          // "google" no longer exists
  "user": null | {
    "email": string, "name": string | null, "picture": string | null,
    "role": "admin" | "user" | "contributor",
    "permissions": { "canUpload": boolean, "canEdit": boolean, "canManageUsers": boolean }
  },
  // only when provider === "firebase", signed in or not:
  "firebase": { "apiKey": string, "authDomain": string, "projectId": string, "tenantId": string | null }
}
```

SPA: `initializeApp({ apiKey, authDomain, projectId })`; if `tenantId` is not null set `getAuth().tenantId = tenantId`
before signing in; sign in with `GoogleAuthProvider`; then `POST /api/session` with `await user.getIdToken()`.

## `POST /api/session` (public; strict rate limit `RATE_LIMIT_AUTH_MAX`)

| Provider | Body | Success |
|---|---|---|
| `mock` | `{ "email": string }` or `{ "role": Role }` (unchanged) | **201** `Session`, `Location: /api/me` |
| `firebase` | `{ "idToken": string }` (1–16 384 chars, no other keys) | **200** `Session` (name/picture from the token) |

Both set `__session=<id>; Path=/; HttpOnly; SameSite=Lax` (+ `Secure` in production) and invalidate the session
in the cookie the request carried.

Errors (no cookie set):

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | body of the wrong shape for the provider (a mock body under firebase or vice versa) |
| 400 | `MALFORMED_JSON` | unparsable JSON |
| 401 | `UNAUTHENTICATED` | firebase: token invalid, expired, wrong project/issuer, wrong or unexpected tenant, unverified email, not a Google sign-in, unknown key |
| 403 | `FORBIDDEN` | identity valid but email not on the allowlist |
| 429 | `TOO_MANY_REQUESTS` | rate limit |
| 503 | `SERVICE_UNAVAILABLE` | firebase: Google's public keys could not be fetched (retry later) — **addition to the brief** |

## `DELETE /api/session` — unchanged: 204, cookie cleared.

## Changes after spec 012 (spec 013 T010, deploy runbook F1)

- The cookie is named `__session` (was `cl_cms_session`): Firebase Hosting forwards only that cookie to Cloud Run
  behind the `/api/**` rewrite. The SPA never reads the cookie, so nothing else in this contract changes.
- Session-dependent `/api` responses carry `Cache-Control: private, no-store`.
