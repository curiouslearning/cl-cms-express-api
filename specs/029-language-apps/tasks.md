# Tasks: Build a language's app list

**Jira**: [CLT-206](https://curiouslearning.atlassian.net/browse/CLT-206)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-apps-builder.md](contracts/language-apps-builder.md), [contracts/engines-api.md](contracts/engines-api.md),
[quickstart.md](quickstart.md)

7 task commits, one pull request. Written with the recommended answers to spec Q1 to Q5; if Miguel picks another
answer, the affected tasks are noted in the spec question and change before implementation.

- All tasks: `cl-cms-express-api`, `express-api-dev`, worktree `.ai-workspace/cl-cms-express-api-clt206`, branch
  `feature/029-language-apps`. One commit per task, subject `<type>(language-apps): <TaskID> <summary> (CLT-206)`, body
  `Spec: specs/029-language-apps/tasks.md#<TaskID>` and `Refs: CLT-206`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) pass before
  each commit, run one at a time in the gate container; `npm run test:db` too for T001, T002, T003 (they touch the
  database).
- Builder scenarios build their own packs with a small step helper (`a <kind> pack <engine>[/<book>][/<lang>] v<n>
  [ready <bytes>] [icon <bytes> <sha>]`) over `createMockContentItemsRepository([...])`, `createMockEnginesRepository`
  and `createMockLanguageAppOverridesRepository`; the seeded fixtures are not used for builder assertions (all seeded
  packs predate spec 028).

## Phase 1: Foundation (schema, repositories, engine setting)

- [ ] T001 [US4] Engines gain `cacheable` (AC13; FR-012, FR-013; research R10; contracts/engines-api.md). `feat`.
  - **Red first**:
    - `src/features/engines/__tests__/engines.repository.feature` (+ `engines.repository.contract.ts`): seeded engines
      have `cacheable` true; `update(slug, { cacheable: false })` changes only that field; `update(slug, { orientation,
      cacheable })` changes both; unknown slug → undefined; an empty patch returns the row unchanged.
    - `engines.service.feature`: update with `cacheable` calls `onChange` once; with neither field is impossible at the
      service (validated at the route).
    - `engines.api.feature`: `GET /api/engines` and `/api/engines/ftm` include `cacheable: true`; editor `PATCH
      {"cacheable":false}` → 200, `cacheable` false, orientation unchanged; both fields → both change; `{}` → 400;
      `{"cacheable":"no"}` → 400; contributor → 403; unknown slug → 404; `{"orientation":"auto"}` still works.
    - `content-items` upload scenario (existing feature file that creates a new engine): the new engine has `cacheable`
      true; a re-upload with settings keeps a `cacheable` false set before.
  - **Change**: `engines.schema.ts` (`cacheable: boolean('cacheable').notNull().default(true)`), `engines.types.ts`
    (`Engine.cacheable`), `engines.validation.ts` (`updateEngineSchema` optional `orientation`, optional `cacheable`,
    refine "at least one of orientation or cacheable"), `engines.repository.ts` (`updateOrientation` → `update(slug,
    patch)`), `.mock.ts`, `.postgres.ts`, `engines.service.ts` (`toEngine`, `update`, reason `engine settings changed`),
    `engines.fixtures.ts`, `content-items.uploads.ts` (new engine `cacheable: true`), `docs/openapi.yaml` (`Engine`
    required + property; PATCH body `minProperties: 1`, `cacheable`), any test helper building an `EngineRecord`.
  - **Migration**: `npm run db:generate -- --name engine_cacheable` → `drizzle/0024_engine_cacheable.sql` + meta;
    `drizzle/down/0024_engine_cacheable.sql` with `-- guard: column engines.cacheable`.

- [ ] T002 [US3] Overrides table and read-only repository (AC12; FR-010, FR-013; research R8, R9, R13; data-model.md).
  `feat`. Depends on nothing in this spec.
  - **Red first** `src/features/language-apps/__tests__/language-apps.repository.feature` (contract, bound to the mock
    in `language-apps.repository.steps.ts` and to Postgres in `language-apps.repository.db.steps.ts`):
    - `findByLanguage('en')` returns only `en` rows, by app key (code-unit), each with every column; unknown code → `[]`;
    - a row stored without state reads back `state` `on` (Postgres default; mock fills the same);
    - the pair (lang code, app key) is unique: on Postgres a second raw insert of the same pair fails (primary key,
      db steps only); the mock built from a seed with a duplicate pair keeps the first, as `insertMissing` does;
    - `deleteByLanguage('en')` removes only `en` rows and returns how many;
    - results are copies (changing a returned row does not change the store).
  - **Change** (new): `language-apps.schema.ts`, `language-apps.types.ts` (`APP_STATES`, `AppState` only for now),
    `language-apps.repository.ts`, `.repository.mock.ts`, `.repository.postgres.ts`
    (`createPostgresLanguageAppOverridesRepository`, `deleteLanguageAppOverrides(tx, code)`, `seedLanguageAppOverrides`),
    `language-apps.fixtures.ts` (research R13), `index.ts` (exports of this task only).
    Wiring: `src/shared/data/repositories.ts` (`languageAppOverrides` in `Repositories`, mock and Postgres factories),
    `src/shared/db/schema.ts`, `src/shared/db/seed.ts`.
  - **Migration**: `npm run db:generate -- --name language_app_overrides` → `drizzle/0025_language_app_overrides.sql` +
    meta (primary key `lang_code, app_key`, no FK); `drizzle/down/0025_language_app_overrides.sql` with
    `-- guard: table language_app_overrides`.

- [ ] T003 [US5] Overrides are deleted with their language (AC12 cascade, spec Q3; FR-011; research R8). `feat`.
  Depends on T002.
  - **Red first** `src/shared/data/__tests__/language-references.feature` (+ `.contract.ts`, mock and db bindings):
    a language with override rows and nothing else is deleted; afterwards `findByLanguage` for it is `[]` and another
    language's rows are still there; override rows do not make the delete `in-use`. On Postgres the rows go inside the
    delete's transaction (a failing dependents step leaves both the language and the rows).
  - **Change**: `src/shared/data/repositories.ts`: mock `deleteDependents` runs the registry clean-up then
    `languageAppOverrides.deleteByLanguage(code)`; Postgres `deleteDependents` runs the registry writer then
    `deleteLanguageAppOverrides(tx, code)`.

## Phase 2: Version choice

- [ ] T004 [P] [US1] `pickLiveVersion` and the one-chooser guard (AC3; FR-002; SC-003; research R1, R2). `feat`.
  - **Red first** `src/features/language-apps/__tests__/language-apps.live-version.feature` (+ `.steps.ts`):
    outline from contracts/language-apps-builder.md (`[]` → none; 1,3,2 → 3; production v1 + development v2 → v2;
    one item → it); the input array is unchanged after the call; guard scenario: no non-test source in
    `src/features/language-apps/` other than `language-apps.live-version.ts` reads `.status` or compares `.version`
    (text rules in research R2), and the guard reports a planted sample as a violation.
  - **Change**: `language-apps.live-version.ts` (new), `index.ts` (export).

## Phase 3: The builder

- [ ] T005 [US1] Build the app list: membership, chosen packs, ids, engine settings, default titles (AC1, AC2, AC4,
  AC8, AC9, AC14; FR-001, FR-003, FR-006, FR-007, FR-009; research R3 to R6, R11, R12). `feat`. Depends on T001, T002,
  T004.
  - **Red first** `src/features/language-apps/__tests__/language-apps.builder.feature` (+ `.steps.ts`), user story 1
    scenarios 1 to 7: two apps `ftm` / `crwp:the-cat` with ids `ftm::en` / `crwp:the-cat::en`; highest version per slot
    (engine 1,3,2 → 3); pack order engine, core, lang with item id, kind, version, total bytes (`packBytes`, null when
    not ready); status ignored; empty language → empty list and 0; active vs draft language → equal lists; other
    languages' packs ignored; engine settings carry orientation, userType, cacheable (false when the engine says so,
    US4 scenario 6) and URL template; default title engine title / book title / book slug when the book has no core
    record (Q1); no override → state `on`, `isDefaultTitle` true, order null; after `build` the repositories hold
    exactly what they held before (no side effects).
    Problems and ordering are not asserted yet; for this task `problems` is `[]` and apps are ordered by title, then
    app key.
  - **Change**: `language-apps.types.ts` (full result types, data-model.md), `language-apps.builder.ts`
    (`createLanguageAppsBuilder`, reads in parallel, grouping, slot choice through `pickLiveVersion` only), `index.ts`.

- [ ] T006 [US2] Problems, `visible` and the visible count (AC5, AC7; FR-004, FR-005, FR-006; research R5). `feat`.
  Depends on T005.
  - **Red first** in `language-apps.builder.feature`, user story 2 scenarios 1 to 7: `missing-runtime` (no engine pack;
    also no engine record → `engine` null); `missing-book-pack`; `missing-icon` (icon null when `iconBytes` or
    `iconSha256` is null, including an old pack with only `iconStorageKey`, Q4); `pack-not-ready` with `kinds` (newest
    not ready while an older one is: newest chosen, Q5); several problems in the fixed order; healthy app has icon
    `static/icons/<lang id>.png` with size and SHA-256, no problems, visible; visible count 2 of 3.
  - **Change**: `language-apps.builder.ts` (problems, icon, visible, `visibleCount`).

- [ ] T007 [US3] Overrides: state, title, order (AC4, AC6, AC10, AC11; FR-001, FR-003, FR-005, FR-008; research R7).
  `feat`. Depends on T006.
  - **Red first** in `language-apps.builder.feature`, user story 3 scenarios 1 to 6: `off` / `removed` listed, not
    visible, still with their problems; override title used and `isDefaultTitle` false, empty title = default; removed
    app keeps title and order; orphan override (no lang pack) → no app and the row still in the repository; order B, A,
    D, C (saved order first, then title with locale compare, then app key); equal saved orders → title, then app key.
  - **Change**: `language-apps.builder.ts` (apply overrides, `byListOrder`).

## Dependencies

```text
T001 ─┐
T002 ─┼─> T005 ─> T006 ─> T007
T004 ─┘
T002 ─> T003
```

T001, T002 and T004 are independent (T004 touches only new files; T001 and T002 both edit `src/shared` wiring only in
T002, so they do not clash). Commit them one at a time in the order listed.

## Traceability (ticket AC → task)

| AC | Task |
| --- | --- |
| 1 two apps `ftm`, `crwp:<book>` | T005 |
| 2 highest version | T004, T005 |
| 3 one `pickLiveVersion`, unit test | T004 |
| 4 fields of each app | T005 (T006 icon/problems/visible, T007 state/title/order) |
| 5 problems block visibility | T006 |
| 6 off/removed listed, not visible | T007 |
| 7 visible count | T006 |
| 8 no lang packs → empty | T005 |
| 9 language status ignored | T005 |
| 10 orphan override: not listed, row kept | T007 |
| 11 ordering | T007 |
| 12 overrides table, unique, cascade | T002, T003 |
| 13 `engines.cacheable`, GET/PATCH | T001 |
| 14 no side effects, mock repositories | T005 |
