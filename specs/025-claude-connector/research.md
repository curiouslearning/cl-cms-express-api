# Research: Claude custom connector

Sources read on 2026-11-13:

- Anthropic, "Add a connector that isn't in the directory": https://claude.com/docs/connectors/custom
- Anthropic, "Authentication for connectors": https://www.claude.com/docs/connectors/building/authentication
- MCP specification 2025-11-25, Authorization: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization
- Search summary of the help-center article 11503834 ("Building custom connectors via remote MCP servers"; the page
  itself answered 404 to the fetch, so only the search summary was seen).

## What was confirmed in Anthropic's and the MCP documents

| Fact | Source |
|---|---|
| Team/Enterprise: an Owner adds the connector in **Organization settings > Connectors** → **Add** → **Custom** (type **Web**), enters a name and the MCP server URL, chooses authentication, **Add**. Members then open **Customize > Connectors**, find the **Custom** connector and click **Connect** with their own account. | connectors/custom |
| Authentication choices: **Sign in now**, **Sign in when needed**, **No sign-in** (+ request headers). OAuth client: **Use Claude's published identity** (CIMD), **Register automatically** (DCR), **Use your own OAuth client**. Options Claude can read from the server are marked **Detected**. | connectors/custom |
| Request headers (static `Authorization`) are a **beta for a limited set of organizations**, hold one shared credential per connector, and cannot be combined with an OAuth `Authorization`. So per-member CMS tokens need OAuth. | connectors/custom |
| Hosted Claude (claude.ai, Desktop, mobile) uses the callback **`https://claude.ai/api/mcp/auth_callback`**; the help-center summary says it may become `https://claude.com/api/mcp/auth_callback`, so allow both. Claude Code uses a loopback redirect on an ephemeral port; servers must accept loopback redirects ignoring the port, for `localhost` and `127.0.0.1`. | connectors/building/authentication, help-center summary |
| DCR: needs `registration_endpoint`; Claude registers as a **public client** and registers a new client on every fresh connection. | connectors/building/authentication |
| PKCE: Claude always sends `code_challenge_method=S256`; the server must advertise `code_challenge_methods_supported: ["S256"]`. | authentication; MCP spec (clients MUST refuse without the field) |
| The `401` must carry `WWW-Authenticate` with `resource_metadata` (RFC 9728); without it Claude probes `/.well-known/oauth-protected-resource/<mcp path>` then `/.well-known/oauth-protected-resource`. The metadata's `resource` must equal the MCP URL as entered, path included. Claude uses only the first `authorization_servers` entry. | authentication; MCP spec |
| The authorization server must serve RFC 8414 (or OIDC discovery) metadata. For an issuer without a path the client tries `/.well-known/oauth-authorization-server`, then `/.well-known/openid-configuration`. | MCP spec |
| Scopes: from `scope` in the challenge, else `scopes_supported` of the resource metadata; Claude adds `offline_access` only if the AS lists it. | authentication; MCP spec |
| Token endpoint: `application/x-www-form-urlencoded`; `/register` is JSON. Claude refreshes on a 401 and up to five minutes before expiry; a dead refresh token must be `invalid_grant`; rotation for public clients must return the new token in the response that invalidates the old one. Discovery/registration/token calls get 10 s, refresh 30 s. | authentication; MCP spec (public clients MUST rotate) |
| Clients MUST send `resource` (RFC 8707) in authorize and token requests; servers MUST only accept tokens issued for them and MUST NOT pass tokens through. | MCP spec |
| The consent screen must show the redirect URI's hostname. | authentication; MCP spec |
| Anthropic's traffic (MCP and discovery) comes from `160.79.104.0/21`; the server must be reachable from there over HTTPS. | authentication |
| Tokens must never be accepted in query strings. | authentication; MCP spec |

## Assumed (not confirmed)

- That Claude's DCR request carries `redirect_uris` with exactly the callback above (a GitHub user report says DCR works
  with both claude.ai and claude.com callbacks; not official).
- That a `client_name` of "Claude" is sent (the help-center summary says the OAuth client name is "Claude").
- That Claude accepts a resource metadata document served at the root well-known path whose `resource` is the
  `/api/mcp` URL (it only reaches it if the path-specific one fails; we serve both).
- That Claude tolerates an `iss` parameter on the redirect (RFC 9207; standard and ignored by clients that do not use it).

## Decisions

### R1 Build the authorization server in this API (no new service)

A small OAuth 2.1 server inside cl-cms-express-api, as a new feature `mcp-oauth`. Alternatives: the MCP SDK's
`mcpAuthRouter` (it wants a static issuer URL at start-up, its own rate limiter and error shapes, and would bypass the
repository/Zod/AppError conventions); an external IdP (Firebase/Google) as the AS (a new service and a mapping from
Google identities to MCP permissions the CMS does not have). Rejected: both add more than they save.

### R2 The pasted MCP token is the user's consent and the permission

The authorize page asks for a `crmcp_` token. The grant stores the MCP token's **id**; every `/api/mcp` request with an
OAuth access token re-reads that MCP token and its owner through the same code as a raw token (`mcp-tokens.principal`).
So permission (`upload`/`edit`), the owner's current role, removal from the allowlist and deletion of the token apply
at once. No session sign-in on the page (the user asked for the token flow; it also works for users whose browser has
no CMS session).

### R3 DCR only, public clients, redirect allowlist

CIMD would make the server fetch arbitrary URLs (SSRF, caching) for little gain with one organization. Registration
accepts only allowlisted redirect URIs (Claude's two callbacks, loopback any port), so a registered client can only
ever send codes back to Claude or to the user's own machine. `token_endpoint_auth_method` is always `none`.

### R4 Opaque random tokens, hashed in Postgres

`crmcpac_` (code), `crmcpat_` (access), `crmcprt_` (refresh) + 32 random bytes base64url. Only SHA-256 hashes are
stored, as for MCP tokens. Opaque tokens let revocation and expiry be checked on every request. The prefixes do not
start with `crmcp_`, so the REST bearer strategy (which only knows `crmcp_`) keeps refusing them (FR-010).

### R5 Audience binding

There is one protected resource (`<base>/api/mcp`). A `resource` parameter, when sent, must equal it (case-insensitive
scheme and host, no trailing slash) or the request fails with `invalid_target`; it is stored on the code and the grant.
Access tokens are only looked up by the `/api/mcp` guard.

### R6 Lifetimes and rotation

Code 5 min, single use (taken atomically: a failed PKCE check still burns it). Access 1 h. Refresh 30 days, rotated
atomically (`UPDATE ... WHERE refresh_token_hash = old RETURNING`), the old access token dies with it. Refresh-token
reuse detection (revoking the family) is not built: the old token simply stops working.

### R7 OAuth error bodies

RFC 6749 requires `{ "error", "error_description" }`, not the CMS envelope. A shared `OAuthError extends AppError`
carries the OAuth code, and the central error handler writes it in the OAuth shape (Principle IV keeps one translator).

### R8 HTML page

The authorize page is server-rendered HTML with escaped values and its own CSP (`default-src 'none'; style-src
'unsafe-inline'; form-action 'self' <redirect origin>; frame-ancestors 'none'; base-uri 'none'`). Invalid client or
redirect URI: an HTML error page (400), never a redirect (open-redirect rule). The form carries the request parameters
as hidden fields and the server validates them again on POST (no server-side state between GET and POST).

**The `/tokens` link (QA note, T013).** The page links to `/tokens` relative to the page's origin. The API has no
setting for the CMS web app's origin (CORS may list several), and in every deployed stack (and the Vite dev proxy) the
web app and `/api` share one origin, so the relative link reaches the Tokens page. With the standalone API on its own
port (`localhost:5713`) the link 404s; the page also names the page ("MCP & developer tools") so a member can find it.
Decision: keep it relative; documented in `docs/claude-connector.md`.

### R9 Rate limits

`POST /api/oauth/authorize` joins the sign-in bucket (10/min/IP). `register`, `token`, `revoke` come from Anthropic's
shared egress range, so they get their own bucket `RATE_LIMIT_OAUTH_MAX` (default 60/min/IP).

### R10 Discovery paths and the reverse proxy

Metadata lives at the standard root paths. The deployed Caddy stack only forwards `/api/*` and `/health/*` to the API;
`/.well-known/oauth-protected-resource*` and `/.well-known/oauth-authorization-server*` must be added (cl-cms-infra-tofu
`stack/Caddyfile`). Without that, Claude still finds the resource metadata only if it is reachable, so the change is
required for production use.

### R11 The general per-IP limit skips `/api/mcp` and Claude's OAuth calls (decided 2026-11-14, T008)

All members' Claude traffic comes from Anthropic's egress range, so the general per-IP limit for `/api`
(`RATE_LIMIT_MAX`, 300/min) would be shared by every member using Claude. **Decision (coordinator, 2026-11-14):** the
general limiter skips `/api/mcp` (it has the per-owner `MCP_RATE_MAX` and `MCP_WRITE_RATE_MAX` buckets) and
`POST /api/oauth/register|token|revoke` (they have `RATE_LIMIT_OAUTH_MAX`). `POST /api/oauth/authorize` (the token
paste, from the member's browser) stays under the strict sign-in limit and the general limit, as before. The previews
exemption is unchanged.

### R13 Only abandoned registrations are pruned (QA re-check, T014)

T012 pruned any client older than 30 days with no code or grant. If Claude keeps a stored `client_id` (not verified
that it re-registers on every connection), a member idle for more than 30 days would meet "an application the CMS does
not know" until the connector was removed and added again. Now a client records `first_granted_at` on its first code
exchange, and only registrations that never got a grant are pruned, once older than 7 days and when no code or grant
names them. A client that ever got a grant is kept for good (one small row per connection; one organization). The prune
is a single statement but is not serialised with an authorization in progress: an abandoned registration older than 7
days could be deleted between its authorize page and the member's Connect, and the member connects again. Indexes on
`client_id` in `mcp_oauth_codes` and `mcp_oauth_grants` serve the two `NOT EXISTS`. Both changes are folded into
migration `0022_mcp_oauth`, which has only existed on this branch (never applied to a shared database).

### R12 Refused `/api/mcp` requests are still limited per IP (QA finding, T009)

T008 left requests that fail authentication on `/api/mcp` with no limit at all (the per-owner buckets run after the
guard). The token guard now counts the requests it refuses in a per-IP bucket of `RATE_LIMIT_MAX` per minute (the
general limit's size, its own counter) and answers 429 once an address has used it up; authenticated requests are never
counted or refused by it. The check runs after the lookup, not before: all members' Claude traffic shares Anthropic's
addresses, so blocking an address before the lookup would lock every member out because one member's token was
revoked and Claude keeps retrying it. Each refused request still costs one indexed hash lookup; a flood beyond that is
for the reverse proxy, stated as a deploy requirement in `docs/claude-connector.md` (T015). Off with `RATE_LIMIT_ENABLED=false`, like the general limit.
