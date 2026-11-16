# Tasks: Claude custom connector

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/oauth-endpoints.md](contracts/oauth-endpoints.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII), subject `<type>(claude-connector): <TaskID> <summary>`, body
`Spec: specs/025-claude-connector/tasks.md#<TaskID>`. `npm run typecheck`, `npm run lint`, `npm run test:coverage`
(>= 80 %), `npm run build` and `npm run test:db` pass before each commit (Docker, see CLAUDE.md). Scenarios first,
seen red, inside each task.

## Phase 1: Foundations

- [X] T001 [US4] OAuth error bodies (R7).
  - **Red first**: `src/shared/http/__tests__/error-handling.feature`: a route throwing
    `new OAuthError('invalid_grant', 'The code was already used', 400)` answers 400
    `{ "error": "invalid_grant", "error_description": "The code was already used" }` and nothing else.
  - **Add**: `OAuthError` in `src/shared/http/errors.ts`; the error handler writes its body.

- [X] T002 [US1] Tables, migration and repository (data-model.md).
  - **Red first**: `src/features/mcp-oauth/__tests__/mcp-oauth.repository.feature` (mock in `npm test`, Postgres in
    `npm run test:db`): clients stored and found; a code is taken once (second take is undefined); grants found by
    access and refresh hash; rotation replaces both hashes and fails for an old refresh hash; delete; purge removes
    expired codes and grants only.
  - **Add**: `mcp-oauth.schema.ts`, `.repository.ts`, `.repository.mock.ts`, `.repository.postgres.ts`,
    `.fixtures.ts` (empty), `index.ts` exports; `repositories.ts`, `schema.ts`, `seed.ts`; migration
    `0022_mcp_oauth.sql` and `drizzle/down/0022_mcp_oauth.sql` with guards; the migration head in
    `rollback.db.feature`/`scripts.db.feature` moves to 0022, plus a scenario: a registered client makes the rollback
    of 0022 need `--allow-data-loss`.

- [X] T003 [US1, US3, US4] Service rules (FR-004..FR-010, R3, R5, R6).
  - **Red first**: `mcp-oauth.service.feature` with a fake clock and fake MCP-token ports: registration (allowlist,
    loopback, fragment, bad grant types); authorization checks (unknown client and unregistered redirect → page error;
    loopback port ignored; bad response type, missing/plain PKCE, wrong resource → redirect errors keeping state);
    approve with a valid/invalid token; deny; code exchange (success; wrong verifier, client, redirect URI; reuse;
    expiry; MCP token gone); refresh rotation (old refresh and old access die; expired; other client; MCP token gone
    → grant deleted); revoke by access or refresh token; access-token resolution honours expiry.
  - **Add**: `mcp-oauth.service.ts`, `mcp-oauth.redirects.ts`, `mcp-oauth.types.ts`, `mcp-oauth.validation.ts`.

- [X] T004 [US1, US2] MCP-token principal accepts delegated tokens (FR-010, FR-011, R2).
  - **Red first**: `mcp-tokens.principal.feature`: with a delegated resolver for the `crmcpat_` prefix, a delegated
    token resolves to its MCP token's principal (permission and capped role); a delegated token of a deleted MCP token
    or of a removed owner is invalid; an unknown delegated token is invalid; without the resolver such a token is
    invalid; `verifyRawToken` returns the token id and owner for a valid `crmcp_` token and null otherwise;
    `isTokenActive(id)` follows deletion and allowlist removal.
  - **Add**: optional `delegated` port in `mcp-tokens.principal.ts`; `createTokenVerifier` exported from the index.

## Phase 2: HTTP

- [X] T005 [US1, US3, US4] OAuth and discovery endpoints (FR-001, FR-002, FR-004..FR-008, FR-012, FR-013).
  - **Red first**: `mcp-oauth.api.feature` (steps in `mcp-oauth.api.steps.ts`, mocks and Postgres): both metadata
    documents and their `PUBLIC_API_BASE` form; registration 201/400; the authorize page (200 HTML with the client name,
    redirect host, `/tokens` link, CSP), the HTML 400 page for an unknown client, redirect errors; posting a valid token
    → 303 with code, state and iss; an invalid token → 400 page without the token; cancel → access_denied; code
    exchange and refresh over form bodies with `Cache-Control: no-store`; OAuth error bodies; revoke; the rate limits
    (authorize in the sign-in bucket, token in `RATE_LIMIT_OAUTH_MAX`); `MCP_ENABLED=false` → 404; no raw secret in
    the logs.
  - **Add**: `mcp-oauth.routes.ts`, `mcp-oauth.discovery.ts`, `mcp-oauth.page.ts`, `mcpOAuthModule`; mounts and
    rate limits in `src/app.ts`; `RATE_LIMIT_OAUTH_MAX` in `src/config/env.ts`, `app-options.ts`, `.env.example`,
    `env.README.md`; operations in `docs/openapi.yaml`.

- [X] T006 [US1, US2] `/api/mcp` accepts OAuth access tokens and advertises the metadata (FR-003, FR-010, FR-011).
  - **Red first**: `mcp-oauth.flow.api.feature`: full flow to `tools/list` with the access token; an `upload` MCP token
    hides edit tools; deleting the MCP token → 401 and refresh `invalid_grant`; removing the owner → 401; after a
    refresh only the new access token works (expiry itself is covered in T003); an access token on `/api/engines` → 401; a raw `crmcp_` token still works. The existing
    challenge assertions in `mcp.guard.api.feature` and `mcp.http.api.feature` now expect `resource_metadata`.
  - **Add**: the guard's challenge and the delegated resolver wiring in `src/app.ts`; `docs/mcp-tools.md` (401 row,
    "Connect Claude" pointer).

## Phase 3: Documentation

- [X] T007 [US1] Admin install guide (FR-013, SC-004).
  - **Add**: `docs/claude-connector.md` (the URL to enter, the Owner's steps, the members' steps, revoking, the proxy
    requirement, troubleshooting); links from `README.md` and `docs/mcp-tools.md`; `quickstart.md` rewritten with the
    Docker steps checked against a running API and CMS. Docs only (the repository's doc
    checks run in `npm test`).

## Phase 4: Follow-up decision

- [X] T008 [US1] The general per-IP `/api` limit skips `/api/mcp` and Claude's OAuth calls (FR-014, research R11).
  - **Red first**: `mcp.ratelimit.api.feature`: with a general limit of 3 and an MCP limit of 5, six `tools/list`
    posts from one IP answer `200` five times, then `429` from the per-owner bucket (`RateLimit-Limit: 5`);
    `mcp-oauth.api.feature`: with a general limit of 2 and an OAuth limit of 4, four token calls are answered (400),
    the fifth is 429.
  - **Add**: the exemption in `mountRateLimits` (`src/app.ts`), the step `the general /api limit is N requests per
    minute` in `test/support/mcp-http-steps.ts`; research R11, spec FR-014, plan, `docs/claude-connector.md`,
    `env.README.md`.

## Phase 5: QA findings

- [X] T009 [US4] Refused `/api/mcp` requests are limited per IP (QA MAJOR 1, research R12).
  - **Red first**: `mcp.ratelimit.api.feature`: with a general limit of 3, five requests with `Bearer crmcp_bogus`,
    `Bearer crmcpat_bogus` or a Basic header answer `401,401,401,429,429` (`Retry-After` set); valid tokens from that
    address still answer 200; a minute later the bucket is open again.
  - **Add**: `createRefusalLimiter` in `src/shared/http/rate-limit.ts`; the token guard in `src/app.ts` checks and
    records refusals.

- [X] T010 [US4] OAuth endpoints answer their 429 in the OAuth body (QA MINOR 2).
  - **Red first**: `mcp-oauth.api.feature`: the token call over `RATE_LIMIT_OAUTH_MAX` answers 429
    `{ "error": "temporarily_unavailable", "error_description": ... }` with `Retry-After` and `RateLimit-Limit`.
  - **Add**: the OAuth bucket in `mountRateLimits` rethrows its 429 as an `OAuthError`. RFC 6749 has no rate-limit code
    for the token endpoint; `temporarily_unavailable` (§4.1.2.1) is the closest and is what clients retry on.
    `POST /api/oauth/authorize` (a browser form) keeps the CMS envelope.

- [X] T011 [US1] Issuing a code purges expired codes and grants (QA MINOR 3; spec edge case "purged when new ones
  are issued").
  - **Red first**: `mcp-oauth.service.feature`: an approval five minutes after another removes the first, expired code.
  - **Add**: `approve` calls `purgeExpired` before storing the new code (the exchange already did).

- [X] T012 [US1] Registration prunes unused old clients (QA MINOR 4).
  - **Red first**: repository contract (mock and Postgres): `pruneClients(before)` removes only the clients registered
    before the date that no code or grant names; service: a client unused for 31 days is gone after another
    registration, one with a live (refreshed) grant stays.
  - **Add**: `pruneClients` (mock; Postgres as one `DELETE ... WHERE NOT EXISTS`), `CLIENT_RETENTION_MS` (30 days);
    `register` purges expired codes and grants, then prunes, before storing the new client.

- [X] T013 [US2, US4] Test gaps and the Tokens-page link (QA 5 and 6).
  - **Tests**: registration refuses `https://claude.ai.evil.com/...`, `.../auth_callback/../x`, an upper-case host,
    `http://localhost.evil.com`, `http://localhost:80@evil.com`, `http://127.0.0.1.evil.com`; the authorize check refuses
    the same tricks for a registered loopback URI; through HTTP, after `/revoke` of the refresh or the access token the
    access token gets 401 on `/api/mcp` while the raw MCP token still works. These pin behaviour that was already right,
    so they pass at once (no red step possible).
  - **Decision**: the `/tokens` link stays relative (research R8); documented in `docs/claude-connector.md`.

## Phase 6: QA re-check

- [X] T014 [US1] Prune only abandoned registrations; index `client_id` (QA re-check 1 and 2, research R13).
  - **Red first**: repository contract (mock and Postgres): `markGranted` records the first grant time once; pruning
    keeps a client registered long ago that once got a grant; service: an abandoned registration older than 7 days is
    pruned, a 6-day-old one is kept, a client that got a grant survives 40 idle days after revoking its tokens.
  - **Add**: `mcp_oauth_clients.first_granted_at`, set on the first code exchange; `pruneClients` adds
    `first_granted_at IS NULL`; `ABANDONED_CLIENT_TTL_MS` (7 days) replaces the 30-day retention; indexes
    `mcp_oauth_codes_client_id_idx` and `mcp_oauth_grants_client_id_idx`; migration `0022_mcp_oauth` regenerated
    (branch-only); the Postgres comment on pruning now states the race it does not close.

- [X] T015 [US1] Flood protection is a deploy requirement (QA re-check 3, research R12).
  - **Add**: `docs/claude-connector.md` states that per-IP flood protection for `/api/mcp` (and `/api/oauth/*`)
    belongs at the reverse proxy, because each refused request still costs one indexed lookup. Docs only.

## Dependencies

T001 → T003 → T005 → T006; T002 → T003; T004 → T006; T007 last.
