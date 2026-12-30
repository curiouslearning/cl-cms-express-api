# Tasks: Clear the CDN cache on Publish

**Input**: [spec.md](spec.md). Issue #49. Scenarios first, seen failing. One commit per task, light mode, in order.

## Phase 1: User Story 1 (P1)

- [X] T001 [US1] The Cloudflare adapter (FR-001, FR-002, FR-003, FR-005): `src/shared/cdn/`, with
  `cloudflare-cdn-purger.service.feature`.
- [X] T002 [US1] The settings and the wiring (FR-001, FR-002): `src/config/env.ts`, `src/server.ts`, `.env.example`,
  `env.README.md`; `env-docs.feature` and `env.service.feature`.
- [X] T003 [US1] The fixed warning and the logged reason (FR-004, FR-005, FR-006): `src/features/revisions`,
  `docs/openapi.yaml`; scenarios in `revisions.service.feature` and `revisions.api.feature`.
- [X] T004 [US1] How to switch it on: `docs/deploy.md`.

## Phase 2: Living documents (fragments in `docs/specs/changes/`)

- [X] T005 PRD R-32 and section 9; fragment `49-prd.md`.
- [X] T006 DEVSPEC; fragment `49-devspec.md`.
- [X] T007 TESTSPEC; fragment `49-testspec.md`.

## Phase 3: Review findings

- [X] T008 The zone id is letters and digits only, or start-up stops: `src/config/env.ts`, env docs.
- [ ] T009 One start-up warning when only one of the two `CLOUDFLARE_` settings is set: `src/shared/cdn`,
  `src/server.ts`.
- [ ] T010 `docs/deploy.md`: how to purge again.
- [ ] T011 `docs/deploy.md`: the cache rule respects the origin's `max-age=60`.
- [ ] T012 DEVSPEC for T008 and T009; fragment `49-devspec.md`.
- [ ] T013 TESTSPEC for T008 and T009; fragment `49-testspec.md`.
