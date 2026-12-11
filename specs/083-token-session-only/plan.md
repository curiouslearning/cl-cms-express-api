# Implementation Plan: Tokens can't change app-facing content without Publish

**Branch**: `feature/083-token-session-only` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/083-token-session-only/spec.md`

## Summary

Add the existing `requireSession()` guard, before the role guard, to four routes: `POST /api/publishing/rebuild-requests`,
`DELETE /api/content-items/:id`, `DELETE /api/content-items/superseded` and `POST /api/content-items/:id/previews`.
Document them as `cookieAuth` only in `docs/openapi.yaml` (the contract test reads the guard's `sessionOnly` tag).
Gherkin API scenarios prove a token is refused and nothing changes, and that a session still works. Then the PRD,
DEVSPEC and TESTSPEC are brought up to date, including the token-reachable write inventory from the spec.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22

**Primary Dependencies**: Express 5, Zod 4, jest-cucumber, supertest

**Storage**: none changed (no migration)

**Testing**: `*.api.feature` scenarios through the whole app on the mock data source (`npm test`) and Postgres
(`npm run test:db`); the contract test (`src/shared/http/__tests__/contract.feature`)

**Target Platform**: Linux container, unchanged

**Project Type**: web service

**Performance Goals**: none (one extra in-memory check per request on four routes)

**Constraints**: a token gets the session message before the role message or any lookup (spec 024 rule)

**Scale/Scope**: 4 routes, 2 route files, 1 OpenAPI file, 4 feature files, 3 living documents

## Constitution Check

| Principle | Check |
|---|---|
| I. Feature-driven | Changes stay in `publishing` and `content-items` routes; the shared guard is reused. ✅ |
| II. Strict types | No new types; no `any`. ✅ |
| III. BDD, test-first | Scenarios written first per task, seen red, then the guard added. ✅ |
| IV. Validated boundaries | The guard throws `ForbiddenError`; the central handler answers. ✅ |
| V. Persistence | No schema change. ✅ |
| VI. Green build | Gates per task in fast mode (the user's instruction), full gates at the end of the branch. ✅ |
| VII. Simplicity | No new dependency, no new abstraction. ✅ |
| VIII. Atomic commits | One commit per route (code, scenarios, OpenAPI, `[X]`), then one per living document. ✅ |

Post-design re-check: unchanged, all ✅.

## Project Structure

### Documentation (this feature)

```text
specs/083-token-session-only/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/session-only-writes.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/features/publishing/publishing.routes.ts           # rebuild-requests: sessionOnly, editorOnly
src/features/publishing/__tests__/publishing.api.feature
src/features/content-items/content-items.routes.ts     # DELETE /:id, DELETE /superseded, POST /:id/previews
src/features/content-items/__tests__/content-items.delete.api.feature
src/features/content-items/__tests__/content-items.cleanup.api.feature
src/features/content-items/__tests__/content-items.api.feature   # previews
docs/openapi.yaml
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md
```

**Structure Decision**: single project, existing feature folders.

## Complexity Tracking

None. One deviation from the issue's wording is recorded in the spec's "Open decision": gameplay documents and
library media are not made session-only here.
