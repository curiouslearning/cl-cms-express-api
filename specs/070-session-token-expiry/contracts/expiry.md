# Contract

- `POST /api/session` (both providers): `Set-Cookie: __session=…; Max-Age=1209600; Path=/; HttpOnly; SameSite=Lax`.
- Any request with a valid session whose last renewal is over an hour old: the response carries the same cookie again
  with `Max-Age=1209600`.
- An ended session: treated as no session (401 on guarded routes; `/api/me` `authenticated: false`).
- `McpToken` gains `expiresAt` (date-time, required). An ended token is refused like an unknown one (REST 401, MCP 401
  with `WWW-Authenticate`).
