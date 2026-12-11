# Tasks: Sessions and tokens expire; a token does what its scope says

**Input**: `specs/070-session-token-expiry/` (spec, plan, research, data-model, contracts, quickstart)
**Tests**: required (constitution III): each task writes its scenarios first and sees them fail (red).
**Gates**: fast mode per commit (typecheck, lint, the touched tests with `--maxWorkers=2`); full typecheck, lint and
`npm run test:coverage -- --maxWorkers=2` at the branch end. `npm run test:db` cannot run here (no Docker daemon), so
the Postgres contracts and the 0034 up→down→up round trip are stated as not run in every commit and in the PR.

## Phase 1: Setup

No setup: no new dependency, folder or configuration.

## Phase 2: Foundational (schema; blocks US1, US2, US3)

- [X] T001 Schema and migration: add `expiresAt: instant('expires_at')` (nullable: "null = `created_at` + 14 days")
  to `sessionsTable` in `src/features/session/session.schema.ts` and (nullable: "null = `created_at` + 90 days") to
  `mcpTokensTable` in `src/features/mcp-tokens/mcp-tokens.schema.ts`; replace the plain `mcp_tokens_token_hash_idx`
  with `uniqueIndex('mcp_tokens_token_hash_key')`; run `npm run db:generate -- --name session-token-expiry`; write
  `drizzle/down/<tag>.sql` (guards for both columns; unique index back to the plain one); the mock token repository
  in `src/features/mcp-tokens/mcp-tokens.repository.mock.ts` refuses a duplicate hash; contract scenarios (end stored
  and read back; duplicate hash refused) in `src/features/session/__tests__/session.repository.feature` and
  `src/features/mcp-tokens/__tests__/mcp-tokens.repository.feature`; fixtures and row builders set `expiresAt`.
  Covers US3 (unique hash).

## Phase 3: User Story 1 — a sign-in ends after 14 days without use (P1)

**Independent test**: with an injected clock, a session used on day 13 is renewed and a session idle for 14 days is
anonymous and deleted; sign-in and renewal answers carry `Max-Age=1209600`.

- [X] T002 [US1] Session lifetime in `src/features/session/session.service.ts` (sign-in stores now + 14 days;
  `resolve` refuses and deletes an ended session; `renew(id)` moves the end to now + 14 days when it is over an hour
  short), repository `renew` in `session.repository.ts` / `.mock.ts` / `.postgres.ts`, the renewal middleware in
  `src/features/session/session.renewal.ts` exported from `index.ts` and mounted in `src/app.ts` before the mounts
  (skips bearer and test-header requests), and `maxAge` on the cookie in `session.routes.ts`; scenarios in
  `src/features/session/__tests__/session.service.feature` and `session.api.feature`.

## Phase 4: User Story 2 — a token ends after 90 days and can be revoked (P1)

**Independent test**: a token created now lists `expiresAt` 90 days later; on day 90 it is refused on REST and MCP.

- [X] T003 [US2] Token lifetime: `create` in `src/features/mcp-tokens/mcp-tokens.service.ts` stores now + 90 days;
  `principalOf` in `mcp-tokens.principal.ts` refuses an ended token (REST strategy, MCP resolver, connector verifier);
  `McpToken.expiresAt` in `mcp-tokens.types.ts` and the `McpToken` schema of `docs/openapi.yaml` (required,
  date-time); scenarios in `src/features/mcp-tokens/__tests__/mcp-tokens.service.feature`,
  `mcp-tokens.principal.feature` and `mcp-tokens.api.feature`.

## Phase 5: User Story 4 — a token does what its scope says (P2)

**Independent test**: an `edit` token of a contributor sees `createdBy`; an `upload` token of an editor sees null.

- [X] T004 [P] [US4] Snapshot reads show `createdBy` when `ctx.permission === 'edit'` in
  `src/features/library/mcp/library.snapshot-tools.ts`; scenarios in
  `src/features/library/__tests__/library.snapshots.mcp.feature`.
- [X] T005 [P] [US4] The `upload` permission's meaning (REST pack uploads, slug reservations, every read tool; no
  library media writes) in the `TokenPermission` comment of `src/features/mcp-tokens/mcp-tokens.types.ts` and its
  description in `docs/openapi.yaml`; the existing scenarios in `library.audio.mcp.feature` and
  `library.image.mcp.feature` prove it, so no new scenario.

## Phase 6: Living documents (one commit each)

- [ ] T006 `docs/specs/PRD.md`: R-01 (14-day sign-in renewed on use), R-04 (90-day tokens, unique hash), R-38 (what
  `upload` allows; snapshot author by token); check R-14, R-43 and R-44 and edit them only where their text no longer
  holds; status, date, change log.
- [ ] T007 `docs/specs/DEVSPEC.md`: session and token sections, tables, migrations, snapshot tools; status, date,
  change log.
- [ ] T008 `docs/specs/TESTSPEC.md`: scenario counts of the touched features and the R-01 / R-04 / R-38 rows; status,
  date, change log.

`docs/specs/UISPEC.md` unchanged (the web app already shows sign-in on a 401).

## Dependencies

T001 → T002, T003. T004 and T005 are independent of T001–T003 ([P]). T006–T008 last, in order.

## Parallel example

T004 and T005 touch different files; they could run side by side. Here they run in order (one test process at a time).

## Implementation strategy

MVP: T001 + T002 (sessions expire). Then T003, T004, T005, then the documents.
