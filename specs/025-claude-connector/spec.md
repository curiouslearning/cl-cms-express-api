# Feature Specification: Claude custom connector (OAuth in front of the MCP server)

**Feature Branch**: `feature/claude-connector`

**Created**: 2026-11-13

**Status**: Draft

**Input**: Make the CMS usable as a Claude custom connector that an organization Owner adds in Claude (claude.ai →
Organization settings → Connectors → Add → Custom, by remote MCP server URL), so members can connect and use the CMS
MCP tools from Claude. Builds on spec 021 (MCP server at `POST /api/mcp`, MCP tokens `crmcp_...` created on the
Tokens page) and spec 022 (languages tools).

## Overview

Claude custom connectors reach a remote MCP server by URL and sign users in with OAuth (MCP authorization spec:
protected resource metadata, authorization server metadata, client registration, authorization code + PKCE S256,
refresh). A member cannot paste a static `Authorization` header (request headers are a limited beta, and they hold one
credential for the whole organization, not one per member).

This feature adds a small OAuth 2.1 authorization server to cl-cms-express-api, in front of the existing MCP server.
At the sign-in step the member **pastes a CMS MCP token** they created on the Tokens page. The server checks it and
issues OAuth access and refresh tokens bound to that MCP token, so the MCP token stays the one thing that decides what
Claude may do and the one thing to revoke: deleting it in the CMS cuts Claude off at the next request.

`/api/mcp` keeps accepting raw `crmcp_` tokens exactly as before, and also accepts the new OAuth access tokens. An
unauthenticated request gets `401` with `WWW-Authenticate: Bearer ... resource_metadata="..."` so Claude can discover
the rest.

## Clarifications

### Session 2026-11-13

Decided by the developer under the full design authority the task grants (no question needed the user):

- Q: Which client registration methods? → A: Dynamic Client Registration (RFC 7591) only, public clients
  (`token_endpoint_auth_method: none`). Client ID Metadata Documents are not offered (the server would have to fetch
  arbitrary URLs: SSRF surface) and pre-registered clients are not needed. The Owner picks "Register automatically"
  (Claude marks it *Detected*).
- Q: Which redirect URIs? → A: An allowlist: `https://claude.ai/api/mcp/auth_callback`,
  `https://claude.com/api/mcp/auth_callback` (Anthropic warns it may move there), and loopback `http` URIs on
  `localhost`, `127.0.0.1` or `[::1]` with any port (Claude Code, MCP Inspector, local development; RFC 8252).
- Q: What does the access token allow? → A: Exactly what the MCP token it is bound to allows (permission and the
  owner's current role, re-checked on every request). OAuth tokens work only on `/api/mcp`, never on the REST API.
- Q: Scopes? → A: One scope, `mcp`. Any requested scope is accepted and the grant is issued for `mcp`.
- Q: Lifetimes? → A: authorization code 5 minutes, single use; access token 1 hour; refresh token 30 days, rotated on
  every use (the old one stops working in the same response that returns the new one).
- Q: How does the member reach the sign-in page from Claude, and how do they get a token? → A: Claude opens
  `/api/oauth/authorize`; the page links to the CMS Tokens page (`/tokens` on the same origin) and explains the steps.
- Q: Rate limits? → A: `POST /api/oauth/authorize` (token paste, a guessing target) shares the strict sign-in bucket
  with `POST /api/session` and `POST /api/mcp-tokens`. `register`, `token` and `revoke` are called by Claude's servers
  (a shared egress range), so they get their own per-IP bucket, `RATE_LIMIT_OAUTH_MAX` (default 60 per minute).
- Q: `MCP_ENABLED=false`? → A: the OAuth and discovery endpoints answer 404 too.
- Q: (2026-11-14, coordinator) Should Claude's shared addresses count against the general per-IP `/api` limit? → A: No.
  `/api/mcp` and `POST /api/oauth/register|token|revoke` skip it (they have their own limits); the token paste stays
  under the sign-in and general limits (FR-014).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A member connects Claude with an MCP token (Priority: P1)

An Owner has added the CMS as a custom connector. A member clicks **Connect** in Claude. Claude registers itself, then
opens the CMS sign-in page. The member creates (or copies) an MCP token on the CMS Tokens page, pastes it, and clicks
**Connect**. Claude is sent back with an authorization code, exchanges it for tokens, and lists the CMS tools.

**Why this priority**: it is the whole feature; nothing else matters without it.

**Independent Test**: through HTTP only: register a client, open the authorize page, post a valid MCP token, follow
the redirect, exchange the code with the PKCE verifier, call `tools/list` on `/api/mcp` with the access token.

**Acceptance Scenarios**:

1. **Given** no credentials, **When** a client POSTs to `/api/mcp`, **Then** it gets `401` with
   `WWW-Authenticate: Bearer realm="cl-cms-mcp", resource_metadata="<base>/.well-known/oauth-protected-resource/api/mcp"`.
2. **Given** that URL, **When** it is fetched, **Then** it returns `resource` = `<base>/api/mcp`,
   `authorization_servers` = [`<base>`], `scopes_supported` = [`mcp`], `bearer_methods_supported` = [`header`]; the
   same document is served at `/.well-known/oauth-protected-resource`.
3. **Given** `/.well-known/oauth-authorization-server`, **When** fetched, **Then** it lists the issuer `<base>`, the
   authorize, token, registration and revocation endpoints under `<base>/api/oauth/`, `response_types_supported`
   [`code`], `grant_types_supported` [`authorization_code`, `refresh_token`], `code_challenge_methods_supported`
   [`S256`], `token_endpoint_auth_methods_supported` [`none`] and `scopes_supported` [`mcp`].
4. **Given** a registration with `redirect_uris: ["https://claude.ai/api/mcp/auth_callback"]` and `client_name:
   "Claude"`, **When** POSTed to `/api/oauth/register`, **Then** it gets `201` with a new `client_id`, the redirect URIs,
   `token_endpoint_auth_method: "none"`, `grant_types` [`authorization_code`, `refresh_token`] and no secret.
5. **Given** a registered client, **When** the browser opens `/api/oauth/authorize` with `response_type=code`, the
   client id, its redirect URI, an S256 code challenge, a state and `resource=<base>/api/mcp`, **Then** it gets an HTML
   page (200) that names the client, shows the host it will return to (`claude.ai`), links to the Tokens page, and has
   a token field and **Connect** / **Cancel** buttons.
6. **Given** that page, **When** the member submits a valid MCP token with **Connect**, **Then** the browser is
   redirected (303) to the redirect URI with `code`, the same `state` and `iss=<base>`.
7. **Given** that code, **When** the client POSTs `grant_type=authorization_code` with the code, the client id, the
   redirect URI and the PKCE verifier (form-encoded), **Then** it gets `200` with `access_token`, `token_type: "Bearer"`,
   `expires_in: 3600`, `refresh_token` and `scope: "mcp"`, with `Cache-Control: no-store`.
8. **Given** that access token, **When** the client calls `tools/list` on `/api/mcp`, **Then** it gets the tools the
   bound MCP token may call (an `upload` token does not see `edit` tools), and write calls are logged under the MCP
   token's id.

### User Story 2 - Revoking the MCP token disconnects Claude (Priority: P1)

**Why this priority**: the member and admins must keep one, familiar off switch (the Tokens page).

**Independent Test**: complete US1, delete the MCP token through `DELETE /api/mcp-tokens/{id}`, call `/api/mcp` again.

**Acceptance Scenarios**:

1. **Given** a connected client, **When** the bound MCP token is deleted, **Then** the next `/api/mcp` request with
   the access token is `401` with the same challenge, and refreshing is `400 invalid_grant`.
2. **Given** a connected client, **When** the token's owner is removed from the allowlist, **Then** `/api/mcp` is
   `401`.
3. **Given** a connected client, **When** it POSTs its access or refresh token to `/api/oauth/revoke`, **Then** the
   answer is `200` and both tokens of that grant stop working; the MCP token itself still works.

### User Story 3 - Sessions survive: refresh with rotation (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a refresh token, **When** the client POSTs `grant_type=refresh_token` with it and its client id, **Then**
   it gets a new access token and a new refresh token; the old refresh token and the old access token no longer work.
2. **Given** an access token older than one hour, **When** it is used on `/api/mcp`, **Then** the answer is `401`.
3. **Given** a refresh token of another client, an unknown one, or one older than 30 days, **When** used, **Then**
   `400 invalid_grant`.

### User Story 4 - Bad requests are refused safely (Priority: P2)

**Acceptance Scenarios**:

1. Registration with a redirect URI outside the allowlist (for example `https://evil.example/cb`, `http://example.org/cb`
   or one with a fragment) → `400 invalid_redirect_uri`; with an unsupported `grant_types` or `response_types` →
   `400 invalid_client_metadata`; no `redirect_uris` → `400 invalid_redirect_uri`.
2. Authorize with an unknown `client_id`, or a `redirect_uri` the client did not register → `400` HTML page, never a
   redirect. A loopback redirect URI that differs from the registered one only by its port is accepted.
3. Authorize with `response_type` other than `code` → redirect with `error=unsupported_response_type`; without a code
   challenge or with a method other than `S256` → `error=invalid_request`; with a `resource` other than the MCP URL →
   `error=invalid_target`; all keep `state`.
4. Posting an invalid, unknown or revoked MCP token, or one whose owner is not on the allowlist → `400` page with the
   form again and an error message; no code is issued; the token is never echoed back.
5. **Cancel** → redirect with `error=access_denied` and the state.
6. Token exchange with a wrong verifier, another client's id, another redirect URI, a used code or an expired code →
   `400 invalid_grant`; a code is single use even when the first exchange fails the PKCE check; unknown `client_id` →
   `401 invalid_client`; unknown `grant_type` → `400 unsupported_grant_type`; a missing field → `400
   invalid_request`. Errors use the OAuth body `{ "error": "...", "error_description": "..." }`.
7. A `crmcp_` token keeps working on `/api/mcp` exactly as before; an OAuth access token is refused on the REST API
   (`/api/engines` → `401`).
8. Raw tokens, codes and verifiers never appear in the logs.

### Edge Cases

- `MCP_ENABLED=false`: `/api/oauth/*` and both `/.well-known/...` documents answer 404.
- `PUBLIC_API_BASE` set: every URL in metadata, challenges and `iss` uses it; otherwise the request origin (honouring
  `TRUST_PROXY`).
- A member pastes the token with surrounding spaces: it is trimmed.
- The registered client name is shown HTML-escaped.
- Expired codes and grants are deleted when found and purged when new ones are issued.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Serve protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource/api/mcp` and
  `/.well-known/oauth-protected-resource`.
- **FR-002**: Serve authorization server metadata (RFC 8414) at `/.well-known/oauth-authorization-server`.
- **FR-003**: `401` from `/api/mcp` carries `WWW-Authenticate: Bearer realm="cl-cms-mcp",
  resource_metadata="<base>/.well-known/oauth-protected-resource/api/mcp"`.
- **FR-004**: `POST /api/oauth/register`: Dynamic Client Registration for public clients, redirect URIs from the
  allowlist only.
- **FR-005**: `GET /api/oauth/authorize` validates the request and shows the token page; `POST /api/oauth/authorize`
  takes the pasted MCP token (or a cancel) and redirects with a code (or an error).
- **FR-006**: PKCE `S256` is required; `plain` is refused.
- **FR-007**: `POST /api/oauth/token` supports `authorization_code` and `refresh_token` (form-encoded), rotates refresh
  tokens, and answers OAuth errors.
- **FR-008**: `POST /api/oauth/revoke` (RFC 7009) ends a grant.
- **FR-009**: Codes, access and refresh tokens are random (256 bits), shown once, and stored only as SHA-256 hashes in
  Postgres (a Drizzle migration with its down).
- **FR-010**: OAuth access tokens are accepted only on `/api/mcp`, resolve to their MCP token on every request (token
  still exists, owner still allowlisted, role capped as for raw tokens), and are refused when expired.
- **FR-011**: Raw `crmcp_` tokens keep working on `/api/mcp` and on the REST API as before.
- **FR-012**: Rate limits: `POST /api/oauth/authorize` in the sign-in bucket; register, token and revoke in a per-IP
  bucket `RATE_LIMIT_OAUTH_MAX` (default 60/min).
- **FR-014**: The general per-IP `/api` limit (`RATE_LIMIT_MAX`) does not count `/api/mcp` or `POST
  /api/oauth/register|token|revoke`; the per-owner MCP limits and `RATE_LIMIT_OAUTH_MAX` still apply.
- **FR-013**: The endpoints are in `docs/openapi.yaml`; an admin install guide (`docs/claude-connector.md`) gives the
  URL to enter and the Owner's and members' steps.

### Key Entities

- **OAuth client**: a dynamically registered public client (id, name, redirect URIs).
- **Authorization code**: short-lived, single use, bound to client, redirect URI, PKCE challenge, resource and MCP token.
- **Grant**: an access/refresh token pair bound to a client and an MCP token, with expiries; rotated on refresh.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The full flow (register → authorize → token → `tools/list` → refresh → revoke) passes as one API scenario
  on mocks and on Postgres.
- **SC-002**: Deleting the MCP token makes the next `/api/mcp` call with its OAuth access token fail (0 requests
  succeed after deletion).
- **SC-003**: Every existing MCP and MCP-token scenario still passes, with only the challenge header text updated.
- **SC-004**: An Owner can add the connector by following `docs/claude-connector.md` alone.

## Assumptions

- Claude's servers reach the API over public HTTPS. In the deployed stack only `/api/*` and `/health/*` reach the API
  today; the reverse proxy must also send `/.well-known/oauth-protected-resource*` and
  `/.well-known/oauth-authorization-server*` to it (an infrastructure change outside this repository).
- One organization uses the CMS. Claude registers a client on every fresh connection, so registrations older than 30
  days that no code or grant names are pruned whenever a client registers (T012).
