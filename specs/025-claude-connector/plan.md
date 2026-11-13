# Implementation Plan: Claude custom connector

**Branch**: `feature/claude-connector` | **Date**: 2026-11-13 | **Spec**: [spec.md](spec.md)

## Summary

Add a feature `src/features/mcp-oauth` (an OAuth 2.1 authorization server for the MCP endpoint: discovery documents,
DCR, an authorize page that takes a pasted MCP token, token and revocation endpoints) with three Postgres tables, and
teach the `/api/mcp` token guard to accept its access tokens (resolved to the bound MCP token through the mcp-tokens
principal code) and to advertise `resource_metadata` in its 401 challenge.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5 · **Dependencies**: none new (Node `crypto`, Zod 4,
Drizzle) · **Storage**: Postgres 16 (3 new tables), in-memory mock · **Testing**: Jest + jest-cucumber + supertest ·
**Constraints**: stateless across instances (everything in the repository), secrets hashed, no new runtime dependency.

## Constitution Check

- I Feature-driven: one folder `src/features/mcp-oauth`; `src/app.ts` wires ports (`verifyMcpToken`,
  `mcpTokenActive`) from mcp-tokens' public index and passes the access-token resolver to mcp-tokens as a port. ✅
- II Types: records from `$inferSelect`, inputs from `z.infer`. ✅
- III BDD: service, repository contract (mock + Postgres) and API features; red first per task. ✅
- IV Boundaries: every query/body parsed with Zod; errors are `AppError`s (new `OAuthError`) translated by the central
  handler. Deviation: see Complexity Tracking. ✅
- V Persistence: generated migration with its down; expand only (new tables). ✅
- VI Green build: gates per commit. ✅
- VII Simplicity: no new dependency; factories with explicit deps. ✅
- VIII One commit per task. ✅

## Project Structure

```
src/features/mcp-oauth/
  index.ts                         mcpOAuthModule(deps) → { oauth, protectedResource, authorizationServer, accessTokenOwner }
  mcp-oauth.routes.ts              /api/oauth: register, authorize (GET/POST), token, revoke
  mcp-oauth.discovery.ts           the two well-known routers
  mcp-oauth.page.ts                HTML rendering of the authorize and error pages
  mcp-oauth.service.ts             rules: registration, request checks, codes, PKCE, grants, rotation, revoke
  mcp-oauth.redirects.ts           redirect allowlist and matching
  mcp-oauth.repository.ts|.mock.ts|.postgres.ts|.fixtures.ts|.schema.ts
  mcp-oauth.validation.ts          Zod schemas
  mcp-oauth.types.ts               public shapes (metadata, token response)
  __tests__/                       service, repository contract (+db), api (full flow)
src/features/mcp-tokens/mcp-tokens.principal.ts   delegated (OAuth) bearer tokens, raw-token verification
src/shared/http/errors.ts, error-handler.ts       OAuthError and its body
src/app.ts                                        mounts, rate limits, guard challenge
src/config/env.ts, app-options.ts                 RATE_LIMIT_OAUTH_MAX
docs/openapi.yaml, docs/mcp-tools.md, docs/claude-connector.md
```

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected |
|---|---|---|
| OAuth endpoints answer `{ error, error_description }` instead of the CMS envelope | RFC 6749/7591/7009 clients (Claude) parse that shape | The envelope would break every OAuth client |
| The authorize routes send HTML (page and 400 error page) themselves | It is a browser page; invalid client/redirect must show a page, never redirect | Throwing an AppError would give the member raw JSON |
| `/api/mcp` and Claude's OAuth calls skip the general per-IP limit (T008) | Every member's Claude traffic shares Anthropic's addresses; these paths have per-owner / per-IP limits of their own | A higher `RATE_LIMIT_MAX` would loosen every other route too |
| Mounts outside `/api` (`/.well-known/...`) | RFC 8414/9728 fix those paths | Only `resource_metadata` could move; AS discovery could not |
