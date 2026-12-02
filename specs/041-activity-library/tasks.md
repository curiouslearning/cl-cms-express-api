# Tasks: Activity library, three tiers (CLT-132)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [data-model.md](data-model.md),
[contracts/activity-library-api.md](contracts/activity-library-api.md)

**Gates (FAST MODE, temporary, agreed by George)**: before each task's commit run `npm run typecheck`,
`npx eslint <changed files>` and `npx jest <targeted paths>` (this feature, features touched, the contract test when
routes or `docs/openapi.yaml` change, the architecture test for the new folder), each as its own step with its exit code
checked. Full suite, coverage and `test:db` run in CI. Each commit body carries the fast-mode line.

**Tests first**: each task writes its scenarios first and sees them fail (red) before implementing.

## Phase 1: Foundation

- [X] T001 [US3] language-assets: add `checkOne(app, langCode)` to the service and to the module (one
  library open, CLT-129's check for the app's scope, shaped by `crossCheck`; an `AppError` → `check-failed`), run for
  any app state. Scenarios in `src/features/language-assets/__tests__/language-assets.service.feature`. Files:
  `language-assets.service.ts`, `index.ts`.

## Phase 2: User Story 1, the tree (P1)

- [X] T002 [US1] New feature `src/features/activity-library/`: types, the pure tree builder
  (`activity-library.tree.ts`) and `createActivityLibraryService(deps).tree()`; `index.ts` exports the service
  factory and public types. Service scenarios (`activity-library.service.feature` + steps, with fakes): game and book
  player, reserved engine and book slugs, items without a record, a book-player's lang packs only under books, order
  and determinism, tier summaries. Architecture test passes.

## Phase 3: User Story 2, engine detail (P1)

- [X] T003 [US2] `service.engine(slug)`: settings, engine versions newest first, books with core versions, requirements
  summaries (engine for a game, each book for a book player; `null` when none), `NotFoundError` for an unknown engine.
  Service scenarios.

## Phase 4: User Story 3, lang tier detail (P1)

- [X] T004 [US3] `service.lang(engine, book, code)`: versions, the engine/book/language heads, `app` via `appOf`,
  `library` via `checkApp` (any state; `null` when the language is unknown or there is no app), `NotFoundError` when the
  slot has no version. Service scenarios.

## Phase 5: Routes, wiring and docs (US1–US4)

- [X] T005 [US4] Routes (`activity-library.routes.ts`, `.validation.ts`, `activityLibraryModule` in `index.ts`), export
  `contentSlugSchema` from the engines feature, wire the ports and mount `/api/activity-library` (`signed-in`) in
  `src/app.ts`, document the three operations in `docs/openapi.yaml`. API scenarios
  (`activity-library.api.feature` + steps) through the whole app on the mock data: the tree, the engine detail, a game's
  and a book's lang tier with its app and check, 400/401/404, every role and a bearer token get 200, a contributor gets
  403 on the existing write routes the page uses, and a non-GET to the mount is not served. Contract test passes.

## Phase 6: Review

- [X] T006 Independent review (code-reviewer agent), including read-for-all / edit-for-editors on every route; real
  findings become new tasks below, each its own commit.

### Review findings (T006: PASS WITH FINDINGS, no high; 2 medium, 4 low, 1 nit)

- [X] T007 [US1] (medium) Never drop tiers that do not fit the engine's kind: build books from every book slug and a
  game-level language list from every engine-level lang pack, whatever `hasCoreLevel` says (an engine re-uploaded with
  another core level must not hide uploads Publish still ships). `kind` stays a label. Service scenario; spec edge case.
- [X] T008 [US2] (medium) Requirements as CLT-129 applies them: the engine's list in force is shown for every engine
  (a book player's too), and each book shows its own list (additions and replacements on top of the engine's).
  Service and API scenarios; spec, data model and OpenAPI descriptions.
- [X] T009 [US1] (low) Sort with the shared root collation (`compareText`), not the host's locale.
- [X] T010 [US1] (low) Pick each tier's newest version with `pickLiveVersion`, the one place that decides what Publish
  uses (exported by the language-apps feature).
- [X] T011 (low, nit) Spec: US3 scenario 6 and its clarification follow research R6 (the app comes from the builder
  even for a language outside the list; only the check is null); FR-032 says `x-roles` lists every role.
- [ ] T012 (low, performance) A detail reads only the requested engine's rows: organize the sources filtered to that
  engine, and group items once instead of filtering per node.

## Dependencies

T001 → T004; T002 → T003 → T004 → T005 → T006 → T007–T012 (in order). No parallel tasks (one session, shared files).

## Analysis (2026-12-02, before implementing)

| Requirement | Task |
|---|---|
| FR-001–FR-006, SC-001 | T002 (service), T005 (API) |
| FR-010–FR-013 | T003; 400 in T005 |
| FR-020–FR-023 | T001, T004; 400 in T005 |
| FR-030–FR-032, SC-003, SC-004 | T005 (API, contract), T006 |

No uncovered requirement, no contradiction between spec, plan and data model (the book title and the version sizes
were aligned in the spec before this pass). No migration: nothing to renumber after CLT-220/CLT-185/CLT-133.
