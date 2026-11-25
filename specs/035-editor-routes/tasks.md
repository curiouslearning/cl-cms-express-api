# Tasks: Editor routes for app overrides, deleting one pack version, and safe clean-up

**Jira**: [CLT-213](https://curiouslearning.atlassian.net/browse/CLT-213)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/editor-routes-api.md](contracts/editor-routes-api.md), [quickstart.md](quickstart.md)

**Tests**: MANDATORY (constitution III). Each task carries the scenarios and steps that cover its code; scenarios are
written first and seen to fail.

- One commit per task, subject `<type>(editor-routes): <TaskID> <summary> (CLT-213)`, body
  `Spec: specs/035-editor-routes/tasks.md#<TaskID>` and `Refs: CLT-213`, with the task's `[X]`.
- `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80%) and `npm run test:db` pass before each commit.

## AC traceability

| AC | Spec | Tasks |
| --- | --- | --- |
| 1 GET list, any signed-in | US1.1, FR-001 | T005 |
| 2 PUT state, editors, others 403 | US1.2-3, FR-002 | T004, T005 |
| 3 PUT title, trimmed, empty clears | US1.4, FR-003 | T004, T005 |
| 4 PUT order, 400 and nothing changes | US2, FR-004 | T003 (`putMany` atomic), T004, T005 |
| 5 DELETE override | US1.5, FR-005 | T003, T004, T005 |
| 6 unknown language/app 404, removed → on | US1.6-7, FR-006 | T004, T005 |
| 7 overrides survive new versions | US3, FR-008 | T005 |
| 8 rows only when not default | US1.8, FR-007 | T004, T005 |
| 9 updatedBy, updatedAt | US1.2, FR-007 | T004, T005 |
| 10 DELETE one version, all files | US4.1, US4.6, FR-009, FR-012 | T001, T007 |
| 11 live → 409 unless force; public files kept | US4.2-4, FR-010, FR-011 | T002, T006, T007 |
| 12 next newest after delete | US4.5 | T007 |
| 13 clean-up: newest 2, last 10, no pins | US5, FR-013, FR-014 | T002, T008 |
| 14 validation, API docs, tests | FR-016 | T005, T007, T008 |

## Phase 1: Foundation

- [X] T001 [US4] Object store `list(prefix)` (FR-015; research R3). `feat`.
  - **Red first** `src/shared/storage/__tests__/object-store.service.feature` (memory and local drivers): keys under a
    prefix, sorted; none for an unknown prefix; `.type` sidecars never listed (local); a deleted key is no longer
    listed. `gcs-object-store.service.feature`: the driver asks the bucket for the prefix and answers the names sorted.
  - **Change**: `ObjectStore.list` in `object-store.ts` (memory, local), `gcs-object-store.ts` (`GcsBucket.getFiles`),
    `test/support/fake-gcs-bucket.ts`, every other `ObjectStore` implementation in tests.

- [X] T002 [US4, US5] Pack ids the live and the last 10 revisions use (research R2). `feat`.
  - **Red first** `revisions.repository.feature` (contract, mock and Postgres): `findRecent(2)` answers the 2 highest
    numbers with their files, highest first, any state; `findRecent` on an empty table → `[]`.
  - **Red first** `revisions.references.feature` (service, fake repository): no revision → `liveRevision` null and empty
    sets; live revision's language files → its ids in `live` and `recent`; 12 revisions → only the 10 highest count,
    plus the live one when older; a failed revision with files counts in `recent`; `index.json` and revisions without
    files add nothing.
  - **Change**: `revisions.repository.ts` (+ mock, Postgres), `revisions.references.ts`, `index.ts`.

- [X] T003 [US1, US2] Override writes in the repository (data-model). `feat`.
  - **Red first** `language-apps.repository.feature` (contract, mock and Postgres): `find` → the row or undefined;
    `put` inserts, and replaces an existing row; `remove` → true and the row is gone, false for none; `putMany` writes
    every row; a `putMany` whose row breaks the state check writes none (atomic).
  - **Change**: `language-apps.repository.ts` (+ mock, Postgres).

## Phase 2: App overrides

- [X] T004 [US1, US2] Overrides service (AC2-AC6, AC8, AC9; research R7). `feat`.
  - **Red first** `language-apps.overrides.service.feature` with fakes (builder, repository, clock, languageExists):
    unknown language → not found for each operation; set state off → row stored with by and at; set on with nothing
    else → row deleted; title trimmed; empty/blank/null title clears and deletes a default row; unknown key → not
    found; orphan removed row set to on → allowed (row deleted); order: stored 1..n only for changed rows; missing,
    unknown, removed or repeated keys → validation error with details and no write; reset → row removed; reset of a
    listed key with no row → fine; reset unknown key → not found.
  - **Change**: `language-apps.overrides.ts`.

- [X] T005 [US1, US2, US3] Override routes, mount and API docs (AC1-AC9, AC14). `feat`.
  - **Red first** `language-apps.api.feature` (+ `.api.steps.ts`) on the mock data: GET as contributor; each PUT and the
    reset as editor; contributor writes → 403; bearer edit token may write; unknown language 404; unknown key 404;
    malformed code, key and bodies 400; percent-encoded `crwp%3Athe-cat`; order happy path and 400 with nothing
    changed; removed and off overrides survive a new language pack version (AC7).
  - **Change**: `language-apps.validation.ts`, `language-apps.routes.ts`, `index.ts` (`languageAppsModule`),
    `src/app.ts` mount, `docs/openapi.yaml` (five operations, schemas), `test/support/api-steps.ts` (new steps).

## Phase 3: Delete one version and clean-up

- [X] T006 [US4] Pending pack deletions table, migration and repository (research R4). `feat`.
  - **Red first** `content-items.pending.repository.feature` (contract, mock and Postgres): `add` stores; a second
    `add` of the id keeps the first; `findAll` by time then id; `remove` → count.
  - **Change**: `content-items.pending.schema.ts`, `.repository.ts`, `.repository.mock.ts`, `.repository.postgres.ts`,
    `index.ts`, `src/shared/db/schema.ts`, `src/shared/data/repositories.ts`; migration `0029_pending_pack_deletions`
    with its down.

- [X] T007 [US4] `DELETE /api/content-items/:id` (AC10-AC12, AC14; research R3, R6). `feat`.
  - **Red first** `content-items.delete.service.feature` (fakes): public files deleted manifest first, then the rest,
    then the icon; a failing delete is logged and leaves the deletion pending.
    `content-items.delete.api.feature`: unused version → 204, row, private and public files gone, not pending; live
    version → 409 `VERSION_IS_LIVE`, nothing changed; forced → 200 with `publicFilesKept`, message, public files
    kept, pending; older recent revision → 204, public kept, pending; newest deleted → app list uses the next newest;
    contributor 403; unknown 404; malformed id or `force` 400.
  - **Change**: `content-items.public-files.ts`, `content-items.service.ts` (`deleteVersion`, deps `packReferences`,
    `pending`, `contentObjects`), `content-items.routes.ts`, `content-items.validation.ts`, `index.ts`, `src/app.ts`
    (wire `createRevisionPackReferences`), `docs/openapi.yaml`, `test/support/api-steps.ts`.

- [X] T008 [US5] Clean-up keeps the newest 2 and the last 10 revisions, sweeps kept public files (AC13). `feat`.
  - **Red first** `content-items.service.feature` / `content-items.cleanup.api.feature`: 4 development versions → 1-2 go
    with private and public files; one used by a recent revision stays; pins play no part; production stays; pending
    deletion no longer used → public files deleted, no longer pending; still used → stays pending; GET previews the
    same set.
  - **Change**: `content-items.service.ts` (drop `listPinnedVersions`), `src/app.ts`, `docs/openapi.yaml` summaries.

## Phase 4: QA and review findings

- [X] T009 [US5] Prove the clean-up's "newest 2" is per slot (QA finding 1, AC13). `test`.
  - **Red first** (the check: a service scenario that fails when the slot key drops the language, book or kind)
    `content-items.cleanup.service.feature`: slots `lang ftm fr`, `lang ftm es`, `lang crwp/the-cat en`, `core crwp/the-cat`
    with 3 versions each, plus `engine ftm` with 2 → each slot keeps its own newest 2.

- [X] T010 [US4, US5] Never delete public files a publish may still list (review finding "important", QA findings 2 and
  4; FR-012, FR-014). `fix`.
  - **Red first** `revisions.references.feature`: a running publish (within 10 minutes) is reported, a stale one is not.
    `content-items.cleanup.service.feature` and a new `content-items.delete.service.feature`: while a publish runs, a
    delete or the clean-up keeps the public files and the deletion pending; a revision published between the first
    read and the row delete keeps them too (the references are read again after the row is deleted); a public file that
    cannot be deleted in a single delete leaves it pending.
  - **Change**: `PackReferences.publishRunning`; `createRevisionPackReferences(repository, now)`; `deleteVersion` and
    `removeSuperseded` re-read the references after deleting rows; `src/app.ts`; research R9.
