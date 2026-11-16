# Contract: OAuth endpoints for the Claude connector

`<base>` = `PUBLIC_API_BASE`, else the request's protocol and host. All endpoints answer 404 when `MCP_ENABLED=false`.
OAuth errors (register, token, revoke) use `{ "error": "<code>", "error_description": "<text>" }`.

## Discovery (public, GET, `Cache-Control: no-store`)

`GET /.well-known/oauth-protected-resource/api/mcp` and `GET /.well-known/oauth-protected-resource` → 200

```json
{
  "resource": "<base>/api/mcp",
  "authorization_servers": ["<base>"],
  "scopes_supported": ["mcp"],
  "bearer_methods_supported": ["header"],
  "resource_name": "Curious Learning CMS"
}
```

`GET /.well-known/oauth-authorization-server` → 200

```json
{
  "issuer": "<base>",
  "authorization_endpoint": "<base>/api/oauth/authorize",
  "token_endpoint": "<base>/api/oauth/token",
  "registration_endpoint": "<base>/api/oauth/register",
  "revocation_endpoint": "<base>/api/oauth/revoke",
  "response_types_supported": ["code"],
  "response_modes_supported": ["query"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "code_challenge_methods_supported": ["S256"],
  "token_endpoint_auth_methods_supported": ["none"],
  "revocation_endpoint_auth_methods_supported": ["none"],
  "scopes_supported": ["mcp"],
  "authorization_response_iss_parameter_supported": true
}
```

## `POST /api/mcp` without a usable token → 401

`WWW-Authenticate: Bearer realm="cl-cms-mcp", resource_metadata="<base>/.well-known/oauth-protected-resource/api/mcp"`,
body in the CMS envelope (`UNAUTHENTICATED`), as before.

## `POST /api/oauth/register` (JSON)

Request: `redirect_uris` (required, 1-10), `client_name?` (≤ 200), `grant_types?` ⊆ {authorization_code,
refresh_token}, `response_types?` ⊆ {code}, `token_endpoint_auth_method?`, other fields ignored.

201:

```json
{
  "client_id": "<uuid>",
  "client_id_issued_at": 1794800000,
  "client_name": "Claude",
  "redirect_uris": ["https://claude.ai/api/mcp/auth_callback"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "token_endpoint_auth_method": "none"
}
```

400 `invalid_redirect_uri` (missing, not allowlisted, has a fragment), 400 `invalid_client_metadata` (other bad
fields). Allowlist: `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`,
`http://localhost[:port]/<path>`, `http://127.0.0.1[:port]/<path>`, `http://[::1][:port]/<path>`.

## `GET /api/oauth/authorize`

Query: `response_type`, `client_id`, `redirect_uri`, `code_challenge`, `code_challenge_method`, `state?`, `scope?`,
`resource?`.

- Unknown client, missing or unregistered `redirect_uri` (loopback: port ignored) → 400 HTML error page.
- `response_type` ≠ `code` → 302 to `redirect_uri?error=unsupported_response_type&state=..&iss=<base>`.
- Missing/malformed `code_challenge` (43-128 base64url chars) or method ≠ `S256` → 302 `error=invalid_request`.
- `resource` present and ≠ `<base>/api/mcp` → 302 `error=invalid_target`.
- Otherwise 200 HTML: the client name, the redirect host, a link to `/tokens`, a password field `mcp_token`, buttons
  `decision=allow` (Connect) and `decision=deny` (Cancel), the request as hidden fields.

## `POST /api/oauth/authorize` (form)

The same fields plus `mcp_token` and `decision`. Re-validated as for GET.

- `decision=deny` → 303 `redirect_uri?error=access_denied&state=..&iss=<base>`.
- `decision=allow` with an unknown/revoked token, or an owner off the allowlist → 400 HTML page with the form and an
  error; the token is not echoed.
- Valid → 303 `redirect_uri?code=crmcpac_...&state=..&iss=<base>`.

## `POST /api/oauth/token` (form)

`grant_type=authorization_code`: `code`, `redirect_uri`, `client_id`, `code_verifier`, `resource?`.
`grant_type=refresh_token`: `refresh_token`, `client_id`, `scope?`, `resource?`.

200 (`Cache-Control: no-store`, `Pragma: no-cache`):

```json
{ "access_token": "crmcpat_...", "token_type": "Bearer", "expires_in": 3600, "refresh_token": "crmcprt_...", "scope": "mcp" }
```

Errors: 400 `invalid_request` (missing field), 400 `unsupported_grant_type`, 401 `invalid_client` (unknown
`client_id`), 400 `invalid_grant` (unknown, used or expired code; wrong client, redirect URI or verifier; refresh token
unknown, rotated, expired or of another client; MCP token deleted or owner removed), 400 `invalid_target`.

## `POST /api/oauth/revoke` (form)

`token` (access or refresh), `client_id?`, `token_type_hint?`. 200 `{}` whether or not anything matched (RFC 7009);
when `client_id` is given it must own the grant. 400 `invalid_request` without `token`.

## Rate limits

`POST /api/oauth/authorize`: the sign-in bucket (`RATE_LIMIT_AUTH_MAX`, shared with `POST /api/session` and
`POST /api/mcp-tokens`). `POST /api/oauth/register|token|revoke`: `RATE_LIMIT_OAUTH_MAX` per IP per minute (default 60).
