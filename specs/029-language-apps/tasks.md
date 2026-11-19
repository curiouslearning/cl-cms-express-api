# Tasks: Build a language's app list

**Jira**: [CLT-206](https://curiouslearning.atlassian.net/browse/CLT-206)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-apps-builder.md](contracts/language-apps-builder.md), [contracts/engines-api.md](contracts/engines-api.md),
[quickstart.md](quickstart.md)

8 task commits (T001 to T008). One pull request. Miguel accepted every recommended answer (Q1 to Q7) on 2026-11-19,
so T008 (icon required on language uploads) is in scope.

- All tasks: `cl-cms-express-api`, `express-api-dev`, worktree `.ai-workspace/cl-cms-express-api-clt206`, branch
  `feature/029-language-apps`. One commit per task, subject `<type>(language-apps): <TaskID> <summary> (CLT-206)`, body
  `Spec: specs/029-language-apps/tasks.md#<TaskID>` and `Refs: CLT-206`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) pass before
  each commit, run one at a time in the gate container; `npm run test:db` too for T001, T002, T003 (they touch the
  database).
- Assembler scenarios build plain `LanguageAppsInputs` with a small step helper (`a <kind> pack <engine>[/<book>]
  [/<lang>] v<n> [id <id>] [ready <bytes>] [icon <bytes> <sha>]`, `an engine <slug> user type <t> template <url>
  [cacheable false]`, `a book <engine>/<slug> titled <title>`, `an override <lang> <appKey> [state] [title] [order]`);
  the seeded fixtures are not used for assertions (all seeded packs predate spec 028).
- **Head migration in database tests**: `src/shared/db/__tests__/rollback.db.feature` and `scripts.db.feature` name the
  head migration, the list of rolled-back migrations and the applied count (today `0023_content_item_pack_stats`,
  `24 applied of 24`; e.g. rollback.db.feature lines 30, 37, 54, 62, 70, 80, 91, 109, 127, 129, 159, 161, 166, 185,
  191, 207, 222, scripts.db.feature lines 139, 145, 157, 170). Each migration task updates every such line (grep
  `0023_content_item_pack_stats` and `of 24`): the head becomes the new tag, the rolled-back lists gain it at the front,
  the counts go up by one. Lines that roll back **to** 0023 on purpose (e.g. 135, 146, 154, 229, 237) stay, but their
  expectations are checked. Override fixtures are mock-only, so the 0025 table is empty on the seeded database and the
  "data was dropped from …" assertions do not change; the 0024 guard is default-aware, so untouched engines do not
  block a rollback either.

## Phase 1: Foundation (schema, repositories, engine setting)

- [X] T001 [US4] Engines gain `cacheable` (AC13; FR-012, FR-013; research R10; contracts/engines-api.md). `feat`.
  - **Red first**:
    - `src/features/engines/__tests__/engines.repository.feature` (+ `engines.repository.contract.ts`): seeded engines
      have `cacheable` true; `update(slug, { cacheable: false })` changes only that field; `update(slug, { orientation,
      cacheable })` changes both; unknown slug → undefined; an empty patch returns the row unchanged.
    - `engines.service.feature`: update with `cacheable` calls `onChange` once with `engine settings changed` (no
      existing scenario asserts the old reason `engine orientation changed`; checked).
    - `engines.api.feature`: `GET /api/engines` and `/api/engines/ftm` include `cacheable: true`; editor `PATCH
      {"cacheable":false}` → 200, `cacheable` false, orientation unchanged; both fields → both change; `{}` → 400;
      `{"cacheable":"no"}` → 400; contributor → 403; unknown slug → 404; `{"orientation":"auto"}` still works.
    - `content-items` upload scenario (existing feature that creates a new engine): the new engine has `cacheable`
      true; a re-upload with settings keeps a `cacheable` false set before.
  - **Change**: `engines.schema.ts`, `engines.types.ts`, `engines.validation.ts` (both optional, refine "at least one
    of orientation or cacheable"), `engines.repository.ts` (`updateOrientation` → `update(slug, patch)`), `.mock.ts`,
    `.postgres.ts`, `engines.service.ts` (`toEngine`, `update`, reason `engine settings changed`),
    `engines.fixtures.ts`, `content-items.uploads.ts` (new engine `cacheable: true`), `docs/openapi.yaml` (`Engine`
    required + property; PATCH body `minProperties: 1`, `cacheable`), any test helper building an `EngineRecord`,
    `src/shared/db/__tests__/rollback.db.feature` and `scripts.db.feature` (head → `0024_engine_cacheable`, 25).
    The v1 manifests keep writing `cacheable: true` (not changed; the setting takes effect through v2).
  - **Migration**: `npm run db:generate -- --name engine_cacheable` → `drizzle/0024_engine_cacheable.sql` + meta;
    `drizzle/down/0024_engine_cacheable.sql` with `-- guard: column engines.cacheable default 'true'`.

- [X] T002 [US3] Overrides table and read-only repository (AC12; FR-010, FR-013; research R8, R9, R13, R14;
  data-model.md). `feat`.
  - **Red first** `src/features/language-apps/__tests__/language-apps.repository.feature` (contract, bound to the mock
    in `language-apps.repository.steps.ts` and to Postgres in `language-apps.repository.db.steps.ts`, which inserts
    its rows with raw Drizzle inserts since the repository has no writes):
    - `findByLanguages(['en'])` returns only `en` rows, every column, by app key; `findByLanguages(['en','es'])` both,
      by language then app key; `findByLanguages()` every row; `findByLanguages([])` and an unknown code → `[]`;
    - a row stored without state reads back `on`;
    - db only: a second row with the same (lang code, app key) fails (primary key); a state `paused` fails (CHECK);
    - `deleteByLanguage('en')` removes only `en` rows and returns how many;
    - results are copies (changing a returned row does not change the store).
  - **Change** (new): `language-apps.schema.ts` (table, primary key, CHECK), `language-apps.types.ts` (`APP_STATES`,
    `AppState` only for now), `language-apps.repository.ts`, `.repository.mock.ts`, `.repository.postgres.ts`
    (`createPostgresLanguageAppOverridesRepository`, `deleteLanguageAppOverrides(tx, code)`; no seed function),
    `language-apps.fixtures.ts` (mock-only, research R13), `index.ts` (exports of this task only).
    Wiring: `src/shared/data/repositories.ts` (`languageAppOverrides` in `Repositories`, mock and Postgres factories),
    `src/shared/db/schema.ts`. Database tests: `rollback.db.feature`, `scripts.db.feature` (head →
    `0025_language_app_overrides`, 26).
  - **Migration**: `npm run db:generate -- --name language_app_overrides` → `drizzle/0025_language_app_overrides.sql` +
    meta (no FK); `drizzle/down/0025_language_app_overrides.sql` with `-- guard: table language_app_overrides`.

- [X] T003 [US5] Overrides are deleted with their language (AC12 cascade, spec Q3; FR-011; research R8). `feat`.
  Depends on T002.
  - **Red first** `src/shared/data/__tests__/language-references.feature` (+ `.contract.ts`, mock and db bindings):
    a language with override rows and nothing else is deleted; afterwards `findByLanguages([code])` is `[]` and another
    language's rows are still there; override rows do not make the delete `in-use`. On Postgres the rows go inside the
    delete's transaction (a failing dependents step leaves both the language and the rows).
  - **Change**: `src/shared/data/repositories.ts`: mock `deleteDependents` runs the registry clean-up then
    `languageAppOverrides.deleteByLanguage(code)`; Postgres `deleteDependents` runs the registry writer then
    `deleteLanguageAppOverrides(tx, code)`.

## Phase 2: Version choice

- [X] T004 [P] [US1] `pickLiveVersion` and the one-chooser guard (AC3; FR-002; SC-003; research R1, R2). `feat`.
  - **Red first** `src/features/language-apps/__tests__/language-apps.live-version.feature` (+ `.steps.ts`): outline
    from contracts/language-apps-builder.md (`[]` → none; 1,3,2 → 3; production v1 + development v2 → v2; two v2 with
    ids `b…`/`a…` → `b…` in either input order; one item → it); the input array is unchanged; guard: no non-test
    source in any folder of `LIVE_VERSION_GUARDED_FOLDERS` other than `language-apps.live-version.ts` reads `.status`
    or compares `.version` (rules in research R2), the list contains `src/features/language-apps`, and the guard
    reports a planted sample as a violation.
  - **Change**: `language-apps.live-version.ts` (new), `index.ts` (exports).

## Phase 3: The builder

- [X] T005 [US1] Load and assemble: membership, chosen packs, ids, engine settings with URL, default titles (AC1, AC2,
  AC4, AC8, AC9, AC14; FR-001, FR-003, FR-006, FR-007, FR-009; research R3 to R7, R11, R12, R15, R16). `feat`.
  Depends on T001, T002, T004.
  - **Red first**:
    - `language-apps.assemble.feature` (+ `.steps.ts`, plain inputs), user story 1 scenarios 1 to 8: apps `ftm` /
      `crwp:the-cat` with ids `ftm::en` / `crwp:the-cat::en`; highest version per slot; pack order engine, core, lang
      with kind, id, version, size (`packBytes`, null when not ready); status ignored; empty language → empty list
      and 0; active vs draft language → equal lists; other languages ignored; engine settings carry orientation,
      user type, cacheable (false when the engine says so, US4 scenario 6), URL template and the filled URL; default
      title engine title / book title / book slug (Q1); no override → state `on`, `isDefaultTitle` true, order null;
      apps ordered by title (`compareText`), then app key. Problems and overrides are not asserted yet (`problems`
      is `[]`; `visible` = state on).
    - `language-apps.load.feature` (+ `.steps.ts`, mock repositories): `loadLanguageAppsInputs(deps, ['en'])` returns
      only `en` lang packs and overrides and every engine/core pack, engine and book; with no codes, every language;
      the repositories hold exactly what they held before; `createLanguageAppsBuilder(deps).build('en')` equals
      `assembleLanguageApps(await load(['en']), 'en')`.
  - **Change**: `language-apps.types.ts` (full result types, data-model.md), `language-apps.inputs.ts`,
    `language-apps.assemble.ts` (grouping, slot choice through `pickLiveVersion` only, URL filling, titles,
    ordering), `language-apps.builder.ts`, `index.ts`.

- [X] T006 [US2] Problems, `visible` and the visible count (AC5, AC7; FR-004, FR-005, FR-006; research R5, R15).
  `feat`. Depends on T005.
  - **Red first** in `language-apps.assemble.feature`, user story 2 scenarios 1 to 10: `missing-runtime` with
    `missing: 'engine-pack'`, and with `'engine-record'` (engine settings null); `invalid-engine-settings` for
    `userType` (`teacher` → user type null) and for `url` (`{book}` on a two-tier app, an unknown `{x}`, a relative
    `/ftm/?l={lang}`, a `ftp://` URL → URL null); `missing-book-pack` with `bookSlug`; `missing-icon` with the lang
    pack's id, kind, version (icon null when `iconBytes` or `iconSha256` is null, including an old pack with only
    `iconStorageKey`, Q4); one `pack-not-ready` per unready pack with id, kind, version (newest not ready while an
    older one is: newest chosen, Q5); several problems in the fixed order; healthy app visible with icon
    `static/icons/<lang id>.png`; visible count 2 of 3. (US2 scenario 10, the upload refusal, is T008's.)
  - **Change**: `language-apps.assemble.ts` (problems, icon, user type narrowing, `visible`, `visibleCount`).

- [X] T007 [US3] Overrides: state, title, order (AC4, AC6, AC10, AC11; FR-001, FR-003, FR-005, FR-008; research R7).
  `feat`. Depends on T006.
  - **Red first** in `language-apps.assemble.feature`, user story 3 scenarios 1 to 7: `off` / `removed` listed, not
    visible, still with their problems; override title used (trimmed) and `isDefaultTitle` false; empty or
    whitespace-only title = default; removed app keeps title and order; orphan override → no app (and in
    `language-apps.load.feature`: the row is still in the repository after `build`); packs gone then back → app back
    with its saved state, title and order; order B, A, D, C; equal saved orders → title, then app key.
  - **Change**: `language-apps.assemble.ts` (apply overrides, `byListOrder`).

## Phase 4: Icon required at upload (Q6, accepted)

- [X] T008 Require the icon on language pack uploads (FR-014; research R17; US2 scenario 10).
  `feat`. Independent of T001 to T007; the builder does not change.
  - **Red first** in the content-items upload API feature: a language upload without `icon` → 400 "A language pack
    needs its icon…", no row, nothing written to either store; engine and core uploads without an icon still succeed;
    existing language-upload scenarios that send no icon are given one; after the refusal the next upload gets the next
    version, so no version was allocated (the builder therefore still chooses the earlier, visible version).
  - **Change**: `content-items.uploads.ts` (`checkFiles`), `docs/openapi.yaml` (upload description), scenarios.

## Phase 5: QA fixes (QA round 1, 2026-11-19)

QA verified T001 to T008 at `0fbac0c`: all gates pass; the findings below become tasks, each its own commit.

- [X] T009 [US2] A visible app's URL always passes the v2 schema (QA MAJOR; FR-005, SC-005; research R15). `fix`.
  - **Red first** in `language-apps.assemble.feature`: the URL outline gains `HTTPS://apps.example.org/?l={lang}`,
    `https://apps.example.org/?n=Feed Monster&l={lang}`, `http:/apps.example.org/?l={lang}` and
    `https:apps.example.org/?l={lang}` → `invalid-engine-settings` / `url`, "not an absolute http(s) URL"; new SC-005
    scenario: the visible apps of a realistic list (good and bad engines, book and two-tier apps, overrides) mapped to
    `V2App` (`id`, `engine`, `book`, `title`, `url`, `orientation`, `userType`, `cacheable`, `icon`, `packs` as
    `{ kind, id, size }`) pass `createV2Validator().languageFile`, and the invalid ones are not visible.
  - **Change**: `v2-format.paths.ts` exports `APP_URL_PATTERN` (the schema's `app.url` pattern; the drift test row
    `/$defs/app/properties/url` keeps them equal); `fillUrl` tests the filled string against it (and still parses it).

- [ ] T010 [US2] A refused language upload without an icon leaves the app visible on its earlier version (US2
  scenario 10; restores the T008 builder assertion). `test`.
  - **Red first** in `content-items.uploads.service.feature`: with a ready FTM engine pack, a language upload with an
    icon makes `ftm` visible in the `fr` list on that pack; an upload without an icon is refused (400); the list built
    over the same mock repositories still shows `ftm` visible on the earlier pack.

- [ ] T011 [US5] The overrides go only when the language delete commits (T003 rollback check, tasks T003). `test`.
  - **Red first** db-only `src/shared/data/__tests__/language-delete-dependents.db.feature`: a Postgres languages
    repository whose `deleteDependents` deletes the overrides and then throws; deleting `haitian-creole` fails, and the
    language and its override rows are both still there.

- [ ] T012 Stronger tests (QA 4a to 4e). `test`.
  - (a) off and removed apps assert non-empty problems; (b) a saved title with leading/trailing spaces (sent through a
    quoted step, past Gherkin cell trimming) reads back trimmed; (c) the db override tests assert SQLSTATE `23505`
    (unique) and `23514` (CHECK); (d) a contributor's refused `PATCH /api/engines/ftm` leaves `cacheable` unchanged;
    (e) research.md R2 records that the live-version guard is a text heuristic.

- [ ] T013 Down guards of 0024 and 0025 hold data (QA 5, optional). `test`.
  - **Red first** in `rollback.db.feature`: an untouched 0024/0025 rolls back to 0023 without the flag; an engine with
    `cacheable` false refuses the rollback of 0024 naming `column engines.cacheable (0024_engine_cacheable)`; an override
    row refuses the rollback of 0025 naming `table language_app_overrides (0025_language_app_overrides)`; both pass
    with `--allow-data-loss`.

- [ ] T014 plan.md hand-off: the cl-cms-app impact of T008 (QA 6). `docs`.

## Dependencies

```text
T001 ─┐
T002 ─┼─> T005 ─> T006 ─> T007
T004 ─┘
T002 ─> T003
T008 independent
```

T001, T002 and T004 are independent but all of T001/T002 touch the database test files; commit in the order listed.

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
| 11 ordering | T005 (title, key), T007 (saved order) |
| 12 overrides table, unique, cascade | T002, T003 |
| 13 `engines.cacheable`, GET/PATCH | T001 |
| 14 no side effects, mock repositories | T005 |
| review: visible = publishable (URL, user type) | T005, T006 |
| Q6 icon at upload | T008 |
