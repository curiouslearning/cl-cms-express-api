# Implementation Plan: Origin check on signed-in changes, and locale-independent sort orders

**Branch**: `feature/068-origin-and-sort-orders` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/068-origin-and-sort-orders/spec.md`

## Summary

1. A shared guard, `requireTrustedOrigin` in `src/shared/http/origin-check.ts`, runs after `requireAuth` on every
   `signed-in` and `session` mount (`guardsFor` in `src/app.ts`). For `POST`/`PUT`/`PATCH`/`DELETE` by a `session`
   credential with an `Origin` header, it refuses an untrusted origin with 403 `FORBIDDEN`. Trusted: the `Origin` host
   equals the request's `Host`, the `PUBLIC_API_BASE` origin, or `isOriginAllowed(origin, cors)` (the CORS allowlist,
   plus localhost outside production).
2. The comparators in `languages.repository.ts`, `engines.repository.ts` and `apps.repository.ts` use `compareText`
   from `src/shared/data/collation.ts` instead of `localeCompare`.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22

**Primary Dependencies**: Express 5, jest-cucumber, supertest; `Intl.Collator` (built in)

**Storage**: none changed (no migration); both repositories sort in JS with the shared comparators

**Testing**: `src/shared/http/__tests__/origin.api.feature` (whole app through supertest) and one
`<feature>.order.service.feature` per feature, which replaces `String.prototype.localeCompare` for the scenario with
a reversed order (a stand-in for a host locale that sorts differently) and checks the comparators ignore it

**Target Platform**: Linux container, unchanged

**Project Type**: web service

**Performance Goals**: none (one header parse per signed-in change)

**Constraints**: no configuration change for the deployed stack (shared origin, `CORS_ORIGINS` unset)

**Scale/Scope**: 1 new shared module, `src/app.ts`, 3 repository files, test support steps, 3 living documents

## Constitution Check

| Principle | Check |
|---|---|
| I. Feature-driven | The guard is cross-cutting HTTP infrastructure in `src/shared/http`, with no feature logic; comparators stay in their features and use the shared collation. ✅ |
| II. Strict types | No `any`; the guard reads the existing `CurrentUser.credential`. ✅ |
| III. BDD, test-first | Scenarios first, red, then green, per task. ✅ |
| IV. Validated boundaries | The `Origin` header is parsed with `URL` (as CORS does) and refused through `ForbiddenError`. ✅ |
| V. Persistence | No schema change; mock and Postgres share comparators. ✅ |
| VI. Green build | Fast-mode gates per commit; full gates at the branch end. ✅ |
| VII. Simplicity | Reuses `isOriginAllowed` and `compareText`; no dependency. ✅ |
| VIII. Atomic commits | One commit per task. ✅ |

Post-design re-check: unchanged.

## Project Structure

```text
src/shared/http/origin-check.ts                    # new: requireTrustedOrigin
src/shared/http/__tests__/origin.api.feature (+ .steps.ts)
src/app.ts                                         # guardsFor adds the check to signed-in and session mounts
test/support/api-steps.ts                          # change steps with an Origin (and Host) header
src/features/languages/languages.repository.ts     # byCode
src/features/engines/engines.repository.ts         # bySlug, byEngineThenSlug
src/features/apps/apps.repository.ts               # byId, byAppName, content comparators
src/features/<feature>/__tests__/<feature>.order.service.feature (+ .steps.ts)
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md
```

## Complexity Tracking

None.
