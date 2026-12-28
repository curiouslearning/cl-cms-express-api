# Implementation Plan: Reviewer roles and login (API)

**Branch**: `61-reviewer-roles` | **Date**: 2026-12-28 | **Spec**: [spec.md](spec.md) | **Issue**: #61

## Summary

Two roles, `asset-reviewer` and `game-reviewer`, outside the staff ladder. A mount refuses them unless it says
`reviewers: true`; only the new `/api/review` mount does. A token owned by a reviewer resolves to nobody. An admin lets
a reviewer in on the allowlist, with the languages they cover.

## Technical Context

TypeScript (strict), Node 22, Express 5, Zod 4, Drizzle on PostgreSQL 16, Jest + jest-cucumber. Storage: one nullable
column, `users.review_languages`. No new dependency.

## Constitution Check

- I: the reads live in a new feature, `src/features/review`; users, library, languages and language apps reach it as
  ports wired in `src/app.ts`. Pass.
- II: row type inferred from the schema; inputs from Zod. Pass.
- III: scenarios first; each rule once at the lowest layer. The refusals are one enumeration over the mounted routes
  and registered tools. Pass.
- IV: Zod for query and body; `ForbiddenError`, `BadRequestError`; no new error code. Pass.
- V: one expand-only migration with a guarded down. `review_languages` is non-null for every reviewer, so its guard
  refuses the rollback while one exists. Pass.
- VII: no flag, no permission framework. Pass.

## Design

- `src/shared/auth/auth.ts`: `STAFF_ROLES`, `REVIEWER_ROLES`, `ROLES` = both; `isReviewer(role)`; `requireStaff()`;
  the reviewer roles rank below every staff role, so `lowerRole` never raises one.
- `src/app.ts`: `Mount.reviewers?: true`; `guardsFor` adds `requireStaff()` to `signed-in` and `session` mounts without
  it, after `requireAuth` (401 first) and before the body.
- `mcp-tokens`: `principalOf` answers null for a reviewer owner (REST, MCP, OAuth share it); `create` refuses one.
- `mcp`: `mayCall` is false for a reviewer owner, a second lock behind the first.
- `session`: `permissions.canUpload` is false for reviewers (the other two already are).
- `users`: `reviewLanguages` in create, update and answers; port `languageExists`. Staff with languages is 400; a
  change to staff clears them.
- `review`: `GET /languages`, `/assets?language=&type=&limit=&offset=`, `/games?language=`. The mount is `session`.
  Assets come from the library's list and are answered as the public projections games already get.

## Project Structure

`specs/061-reviewer-roles/` (spec, plan, tasks, checklist); `src/features/review/`;
`src/shared/http/__tests__/reviewer-access.api.feature`.

## Complexity Tracking

None.
