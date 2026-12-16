# Tasks: Home page summary

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III). Each behaviour task writes its Gherkin scenarios first, sees
them fail (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (asked for by the user for this work). Before each commit: `npm run typecheck`, `npm run lint`
and the tests of the files the commit touches; a documents-only commit runs lint and the `env-docs`,
`developer-spec.service` and `architecture` tests. The full gates (`typecheck`, `lint`, `test:coverage`, `test:db`)
run once before the pull request.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [X] T001 [US1, US2, US3] Service. `src/features/home/home.types.ts` (`HomeSummary` and its parts) and
  `src/features/home/home.service.ts` (`createHomeService(deps).summary()`, ports `languages`, `librarySummary`,
  `uiTextAudit`, `appLists`, `checks`, `publishStatus`, `preview`, `revision`). Scenarios first in
  `src/features/home/__tests__/home.service.feature` with fakes (`home.service.steps.ts`): counts by status; missing
  audio over the game types of languages not retired; UI text not approved and the UI text row; apps that cannot be
  published (state on, active, problems) and the row; short checks (`blocking`, `check-failed`); the publish card with no
  live revision, with a live and a running one, the pending changes and a failing preview (`pendingError`); the
  readiness table (order, retired left out, English's UI text null, apps published from the live files, checks per
  status); a non-`AppError` from the preview is thrown.
- [X] T002 [US1, US2, US3] Route, wiring and contract. `src/features/home/home.routes.ts` (`GET /summary`),
  `src/features/home/index.ts` (`homeModule`), the ports and the mount row `/api/home` (signed-in) in `src/app.ts`,
  `docs/openapi.yaml` (`getHomeSummary`, the `HomeSummary` schemas). Scenarios first in
  `src/features/home/__tests__/home.api.feature` (`home.api.steps.ts`): 401 without credentials; a contributor and a
  bearer token read it; the seeded summary's shape; after a publish the live revision, its publisher and the
  language's apps published; a running publish.

## Phase 2: Living documents

- [X] T003 `docs/specs/PRD.md`: R-51 in a new section 6.12 "Home", its traceability row, the version, date, trace
  targets and change-log line.
- [ ] T004 `docs/specs/DEVSPEC.md`: the mount table row, the feature folder list, a new section for `home` (route,
  rules, ports, decisions), the version, date, trace targets and change-log line.
- [ ] T005 `docs/specs/TESTSPEC.md`: a section for the home scenarios, the requirement-coverage row for R-51, the
  counts, the version, date, trace targets and change-log line.

`UISPEC.md` (API) is unchanged: the API serves no new page; the Home page's screen belongs to the web repository's
UISPEC in its own pull request.
