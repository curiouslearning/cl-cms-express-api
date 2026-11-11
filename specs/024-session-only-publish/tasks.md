# Tasks: Session-only publish, promotion and demotion

**Jira**: [CLT-182](https://curiouslearning.atlassian.net/browse/CLT-182)

**Input**: [spec.md](spec.md), [plan.md](plan.md)

One commit per task (constitution VIII), subject `<type>(<scope>): <TaskID> <summary> (CLT-182)`, body
`Spec: specs/024-session-only-publish/tasks.md#<TaskID>` and `Refs: CLT-182`. `npm run typecheck`, `npm run lint`,
`npm run test:coverage` and (when Postgres is available) `npm run test:db` pass before each commit. Scenarios are
written first and seen to fail (Red) inside each task. Tasks revert newest-first.

## Phase 1: Contract test sees route-level session guards

- [X] T001 [US1] Tag `requireSession()` and derive route-level session access in the contract test (FR-006, SC-002, D2).
  - **Red first**: `contract.feature` scenario "A route-level session guard makes its operation session-only": on a
    `signed-in` mount, a route with `requireSession()` is classified `session`, a route without it stays `signed-in`, and a
    router-level `router.use(requireSession())` applies to the routes after it.
  - **Add**: `SessionGuard` type and `sessionOnly` tag in `src/shared/auth/auth.ts`; the derivation in
    `contract.steps.ts`, used by "each operation's security should match the access level of its mount". No route changes.

## Phase 2: The three routes

- [ ] T002 [US1, US2] `POST /api/publishing/publish-requests` is session-only (FR-001, FR-004, FR-005).
  - **Red first**: `publishing.api.feature`: an edit token cannot request a publish (403 `FORBIDDEN`, session message,
    `publish.state` unchanged); an edit token can still request a rebuild (202) and read `/api/publishing` and
    `/api/publishing/changes` (200); an editor with a real session can still publish (202).
  - **Add**: `requireSession()` before `editorOnly` on the route; `security: [cookieAuth]` on `requestPublish`.

- [ ] T003 [US1, US2] Promotion and demotion are session-only (FR-002, FR-003, FR-004, D4).
  - **Red first**: `content-items.api.feature`: an edit token cannot promote (403, item still development), cannot demote
    nor preview a demotion with `dryRun` (403, item still production); an editor with a real session can still promote and
    demote. `mcp-tokens.api.feature` "An edit token acts as a user on content routes" switches to `PATCH` (D4).
  - **Add**: `requireSession()` before `editorOnly` on both routes; `security: [cookieAuth]` on `promoteContentItem` and
    `demoteContentItem`.
