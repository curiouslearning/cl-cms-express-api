# Implementation Plan: Users list with active and deactivated users

**Branch**: `117-users-status` | **Date**: 2026-12-16 | **Spec**: [spec.md](spec.md)

## Summary

The users feature already keeps removed users (deactivated rows, spec 037-user-ids) and its repository already reads
every row (`findAll`); only the service filters them out. This change lets `GET /api/users` choose who is listed
with a query filter `status=active|deactivated|all` (default `active`, today's answer) and adds `status` and
`deactivatedAt` to every `User` the users routes answer. No table, no migration, no repository change, no new route,
no new error code, no MCP tool.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5, Zod 4
**Storage**: the existing `users` table (`deactivated_at` already stored); mock and Postgres repositories unchanged
**Testing**: Jest + jest-cucumber: `users.service.feature` (mock repository, fixed clock), `users.api.feature`
(supertest on the whole app; mocks in `npm test`, Postgres in `npm run test:db`), the contract test for
`docs/openapi.yaml`
**Constraints**: expand/contract: a client sending no filter gets exactly today's users; the two new fields are
additive
**Scale**: tens of users; one read of the table, filtered in the service

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | Changes stay inside `src/features/users` (validation, service, routes, types); nothing outside imports its internals |
| II. Strict types | `UserStatus = 'active' \| 'deactivated'` and the list filter type from the Zod schema (`z.infer`); no `any` |
| III. BDD, test-first | Service and API scenarios written first and seen red. The repository contract is unchanged (its `findAll` already answers every row, covered by `users.repository.feature`) |
| IV. Validated boundaries | The query is parsed with `listUsersQuerySchema` (`z.enum(...).default('active')`); a bad value is the existing 400 `VALIDATION_ERROR` |
| V. Typed persistence | No schema change, no migration |
| VI. Green build | Fast mode per commit; full gates once before the pull request |
| VII. Simplicity | One query parameter, two fields; no new route (bringing back = adding the email again, unchanged) |
| VIII. Atomic commits | One commit per task |

## Project Structure

```
src/features/users/
  users.types.ts        # User gains status and deactivatedAt; UserStatus
  users.validation.ts   # listUsersQuerySchema (status: active | deactivated | all, default active)
  users.service.ts      # list(status = 'active'); toUser fills status and deactivatedAt
  users.routes.ts       # GET / parses the query
  __tests__/users.service.feature, users.service.steps.ts
  __tests__/users.api.feature
docs/openapi.yaml       # listUsers: parameter status, 400; User: status, deactivatedAt
```

## Response (contract)

```
GET /api/users?status=active|deactivated|all   (admin, session; default active)
200 User[] by email
User { id, email, role, note, addedBy, autoAddManifest, createdAt,
       status: 'active' | 'deactivated', deactivatedAt: DateTime | null }
400 VALIDATION_ERROR for any other status value
```

## Complexity Tracking

None.
