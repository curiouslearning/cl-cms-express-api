---

description: "Tasks for spec 030, game asset requirements (API)"
---

# Tasks: Game asset requirements (API)

**Jira**: [CLT-129](https://curiouslearning.atlassian.net/browse/CLT-129)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/game-asset-requirements-contract.md](contracts/game-asset-requirements-contract.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `clt-129` from `main` (`0b6a203`).

**How this feature was built**: CLT-129 was built first, one piece at a time with the product owner, to find out what
the spec should say; this spec was written from that code. The implementation is therefore recorded as delivered
(T003), not redone task by task. The open tasks close the gaps the constitution asks for before merge (plan.md, "Gaps
to close before merge").

**Tests**: MANDATORY (constitution Principle III). T003 lists the scenarios the delivered code has; T004 and T005 add
the repository and API scenarios it lacks.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependencies)
- **[Story]**: the user story (US1 to US6)

## Commits (constitution Principle VIII)

- One task = one commit: the task's code, its tests, and its `[X]` in this file. typecheck, lint and test (incl.
  coverage) pass at every commit.
- Subject: `<type>(requirements): <TaskID> <imperative summary> (CLT-129)`; body line:
  `Spec: specs/030-game-asset-requirements/tasks.md#<TaskID>`; trailer `Refs: CLT-129`.
- T003, the delivered implementation, is one commit (plan.md, Complexity Tracking).

---

## Phase 1: Spec

- [X] T001 Spec artifacts: `specs/030-game-asset-requirements/` (spec, plan, research, data model, quickstart,
  contract, tasks, checklist), one `docs(requirements)` commit (`5d98f11`).
- [X] T002 Fix T001: the plan and tasks record the CLT-129 code as delivered instead of a rebuild, and every spec file
  speaks of "the code" instead of "the POC". One `docs(requirements)` commit.

---

## Phase 2: The delivered implementation (US1 to US6)

- [X] T003 Game asset requirements, as built for CLT-129 (FR-001 to FR-035; US1 to US6), one commit.
  - **Feature** `src/features/requirements/`: `requirements.types.ts`, `requirements.validation.ts`,
    `requirements.check.ts`, `requirements.merge.ts`, `requirements.sets.ts` (FTM's built-in draft),
    `requirements.package.ts`, `requirements.service.ts`, `requirements.routes.ts`, `requirements.repository.ts`,
    `requirements.repository.mock.ts`, `requirements.repository.postgres.ts`, `requirements.schema.ts`, `index.ts`
    (`requirementsModule`).
  - **Upload**: `content-items.uploads.ts` (`readPackage`: read before the store, save after the record),
    `content-items.types.ts` (`RequirementsNotice`, `UploadResult.requirements`), `content-items/index.ts`.
  - **Wiring and storage**: `src/app.ts` (the ports, the mount, warnings for refused files),
    `src/shared/data/repositories.ts`, `src/shared/db/schema.ts`, `drizzle/0023_requirements.sql`, its down file and
    the drizzle meta.
  - **Docs**: `docs/openapi.yaml` (every route, tag `requirements`; `UploadResult.requirements`).
  - **Scenarios**: `requirements.check.feature` (10: the pure check), `requirements.lists.feature` (24: lists,
    versions, activation, the log, checks, books, dry runs, files and ZIP outcomes), `requirements.package.feature`
    (3: finding and reading the file in a ZIP), `content-items.package.service.feature` (2: the upload reads the file
    first and reports it), and the new migration head in `rollback.db.feature` and `scripts.db.feature`.
  - **Gates at the commit** (2026-11-18): typecheck, lint, 2,948 unit tests, build, and 1,679 of 1,679 database tests.

---

## Phase 3: Gaps to close before merge

- [ ] T004 [P] Repository contract scenarios (Principles III and V).
  - **Add**: `src/features/requirements/__tests__/requirements.repository.feature` / `.steps.ts`, run on the mock in
    `npm test` and on Postgres in `npm run test:db`: revisions count 1, 2, 3 per list, separately for a game and each
    of its books; versions come back newest first; a missing revision is empty; activations come back newest first,
    in insertion order at the same instant; Postgres refuses a second row with the same list and revision
    (`ConflictError`).
- [ ] T005 [P] API scenarios (Principle III).
  - **Add**: `requirements.api.feature` / `.steps.ts`, on mocks in `npm test` and on Postgres in `npm run test:db`:
    a contributor reads FTM's list, its versions, a version and the log, and checks English (200); a game with no list
    is 404 on `GET /{engine}` and `no-requirements` on the check; an unknown language is 404, an empty one 400; without
    a session, 401; an admin saves (201), activates (200), dry-runs (200) and imports (201, then 200 with `created:
    false`); a stale `baseRevision` is 409 `REQUIREMENTS_REVISION_CONFLICT`; an unknown body field is 400; revision 0 is
    400; a user and a contributor get 403 on every admin route; the same answers under `/{engine}/cores/{book}`.
- [ ] T006 [P] Record types inferred from the tables (Principle II), no behaviour change.
  - **Change**: `requirements.repository.ts`: `RequirementVersionRecord` and `ActivationRecord` from the tables'
    `$inferSelect` (`seq` left out) instead of written by hand.
- [ ] T007 QA verification: an independent QA agent checks every acceptance scenario of spec.md against the code and
  the scenarios, and re-runs `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run build`.
  Findings become new tasks (T010 onwards), one commit each.

---

## Phase 4: Keeping up with `main`

- [X] T008 Fix T001 and T003: merge `main` (CLT-203, the public content bucket; CLT-204, pack extraction at upload)
  into `clt-129`, as one merge commit.
  - `main`'s own migration took the number 0023 (`0023_content_item_pack_stats`), so the requirements migration is
    generated again as `drizzle/0024_requirements.sql` (the same SQL), with its down file. The database scenarios
    name `0024_requirements` as the head, and the requirements rollback scenario rolls back to
    `0023_content_item_pack_stats`.
  - `main`'s CLT-203 took the spec number 027, so this spec folder moved to `specs/029-game-asset-requirements/`
    (030 since T009). Commits T001 to T003 name the old folder in their `Spec:` lines.
  - The upload still reads the requirements file before the pack is extracted and the ZIP stored, and saves it
    where CLT-204 removed the manifest hooks.
- [X] T009 Fix T008: merge `main` again (CLT-206, a language's app list, its overrides and engine caching) into
  `clt-129`, as one merge commit.
  - `main`'s own migrations took the numbers 0024 and 0025 (`0024_engine_cacheable`, `0025_language_app_overrides`),
    so the requirements migration is generated again as `drizzle/0026_requirements.sql` (the same SQL), with its down
    file. The database scenarios name `0026_requirements` as the head, `main`'s new rollback scenarios for 0024 and
    0025 keep their checks, and the requirements rollback scenario rolls back to `0025_language_app_overrides`.
  - `main`'s CLT-206 took the spec number 029, so this spec folder is now `specs/030-game-asset-requirements/`.
    Commits T001 to T008 name the old folders in their `Spec:` lines.
  - The upload code merges on its own: CLT-206's required icon applies to language packs, which never carry a
    requirements file. The scenario that uploads a language pack (`content-items.package.service`) now attaches an
    icon, as CLT-206's own upload scenarios do.

---

## Dependencies & Execution Order

- T001 → T002 → T003 → T004, T005, T006 (independent: different files) → T007.
- T008 and T009 (the merges with `main`) came after T003. If `main` gains another migration before this merges,
  `0026_requirements` is generated again with the next number in its own task, as T008 and T009 did (the migration
  runner skips a migration older than the newest applied one).
