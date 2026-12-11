# Implementation Plan: Sessions and tokens expire; a token does what its scope says

**Branch**: `feature/070-session-token-expiry` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

## Summary

One migration adds nullable `sessions.expires_at` and `mcp_tokens.expires_at` and replaces the plain
`mcp_tokens_token_hash_idx` with a unique index. Sessions store their end at sign-in (now + 14 days); the session
service refuses and deletes ended sessions (`resolve`) and renews valid ones at most hourly (`renew`). A small
middleware of the session feature, mounted in `src/app.ts` before the API mounts, calls `renew` for a request that
carries the session cookie and no bearer token or test header, and re-sends the cookie with `Max-Age` when it renewed. Tokens store their end at creation (now + 90 days); the shared
`principalOf` (REST strategy, MCP resolver, connector verifier) refuses ended tokens; `McpToken` gains `expiresAt`. The
snapshot read tools show the author by `ctx.permission`. The `upload` permission's meaning is documented (the
existing media-tool scenarios already prove an upload token is refused there).

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22 · **Dependencies**: Express 5, Drizzle, jest-cucumber
**Storage**: PostgreSQL 16 (migration `0034_session-token-expiry` + `drizzle/down/0034_session-token-expiry.sql`); mocks
**Testing**: repository contracts (mock in `npm test`, Postgres in `npm run test:db`), service and API scenarios with
an injected clock · **Constraints**: expand/contract: the previous image writes rows with `expires_at` null, which the
new code treats as `created_at` + lifetime · **Scale**: sessions and tokens are a few hundred rows

## Constitution Check

| Principle | Check |
|---|---|
| I | Expiry rules live in `session` and `mcp-tokens`; the renewal middleware is exported from the session feature's `index.ts` and mounted in `src/app.ts`. ✅ |
| II | Record types stay `$inferSelect`; `expiresAt: Date \| null`. ✅ |
| III | Scenarios first per task; clocks injected. ✅ |
| IV | No new input; cookie options in one place. ✅ |
| V | Generated migration with a down (guards for both columns), expand/contract (nullable columns, index). ✅ |
| VI/VIII | Fast-mode gates per commit; `test:db` (round trip) cannot run here (no Docker daemon) and is stated as not run. ✅ |
| VII | No dependency. ✅ |

## Complexity Tracking

| Item | Why |
|---|---|
| Renewal middleware next to the auth strategy | Strategies see only headers; setting the cookie needs the response. Costs one extra session read per cookie request (a few hundred rows; acceptable). |
