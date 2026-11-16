# Implementation Plan: Session-only publish, promotion and demotion

**Branch**: `feature/CLT-182-session-only-publish` | **Date**: 2026-11-11 | **Spec**: [spec.md](spec.md) | **Jira**: CLT-182

## Summary

Add the existing `requireSession()` guard before `requireRole(EDITOR_ROLES)` on three routes, declare those operations
`cookieAuth`-only in `docs/openapi.yaml`, and teach the OpenAPI contract test to see route-level session guards (today it
only compares an operation's security with its mount's access level, so a session-only route on a `signed-in` mount
could not be documented as `cookieAuth`).

## Technical Context

TypeScript (strict) on Node 22, Express 5, Jest + jest-cucumber + supertest. No storage change, no migration, no new
dependency. Bearer and session credentials already exist (`CurrentUser.credential`); API steps already have
`I use a bearer "edit" token owned by …` and `I sign in with a session as an editor`.

## Design

- **D1 Route guard**: `router.post(path, sessionOnly, editorOnly, handler)` where `sessionOnly = requireSession()`, in
  `publishing.routes.ts` and `content-items.routes.ts`. The mounts stay `signed-in` (rebuild and the GETs are unchanged).
- **D2 Tag the guard**: `requireSession()` returns a handler tagged `sessionOnly: true` (a `SessionGuard` type), like
  `requireRole` tags `allowedRoles`. The contract test reads the tag: an operation is `session` when its mount is
  `session` or its route (or a preceding router-level layer) carries a session guard. Mounted `session` routers keep
  working unchanged. Behaviour of the guard does not change.
- **D3 Error**: unchanged `ForbiddenError('This action requires a signed-in session')` → 403 `FORBIDDEN`.
- **D4 Existing scenario**: `mcp-tokens.api.feature` "An edit token acts as a user on content routes" used promotion as
  its editor-only example. It switches to a still-token-allowed editor route (`PATCH /api/content-items/{id}`), keeping
  its intent (an edit token acts as a `user`).

## Constitution Check

- I Feature-driven: changes stay in each feature's routes; shared change is the auth guard tag only. PASS
- II Types: `SessionGuard` typed like `RoleGuard`; no `any`. PASS
- III BDD test-first: API scenarios written first and seen red per task; contract scenario for D2. No repository or
  service behaviour changes, so no new repository/service scenarios. PASS
- IV Errors: reuses `ForbiddenError` via the central handler. PASS
- V Persistence: no change. PASS
- VI Gates: typecheck, lint, test:coverage, test:db, build at each commit. PASS
- VII Simplicity: no new dependency or abstraction beyond a tag. PASS
- VIII One commit per task, revertable newest-first. PASS

## Complexity Tracking

None.
