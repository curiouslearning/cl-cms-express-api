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
  `uiTextAudit`, `appLists`, `checks`, `publishStatus`, `preview`, `revisionFiles`). Scenarios first in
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
- [X] T004 `docs/specs/DEVSPEC.md`: the mount table row, the feature folder list, a new section for `home` (route,
  rules, ports, decisions), the version, date, trace targets and change-log line.
- [X] T005 `docs/specs/TESTSPEC.md`: a section for the home scenarios, the requirement-coverage row for R-51, the
  counts, the version, date, trace targets and change-log line.

`UISPEC.md` (API) is unchanged: the API serves no new page; the Home page's screen belongs to the web repository's
UISPEC in its own pull request.

## Phase 3: Review of pull request #126

The independent review found three should-fix items (T006 to T008) and five nits (T009 to T013). Each is one task and
one commit; behaviour changes write their scenarios first and see them fail.

- [X] T006 (finding 1) Bounded work per language. `home.service.ts` reads each language's library summary and checks
  one language at a time, as `revisions.snapshot.ts` does, instead of all at once (a Postgres pool of 8). Scenario in
  `home.service.feature`: no two languages are read at the same time. `spec.md` records sharing one opened library
  between the summary and the checks as later work.
- [X] T007 (finding 2) One bad language does not fail the page. A language whose library summary or checks throw is
  answered with what could be read: `library` null, or its visible apps counted as `checkFailed` and listed in
  `attention.shortChecks` with a fixed message; the row's `failed` lists the parts (`library`, `checks`); the error is
  logged (new `logger` port). Service and API scenarios; `docs/openapi.yaml`, DEVSPEC section 38 and `spec.md`.
- [X] T008 (finding 3) Only a preview's client error (status below 500, the documented 422 `V2_INVALID_FILE`) becomes
  `pendingError`; a 5xx `AppError` fails the summary. Service scenario; DEVSPEC section 38.
- [X] T009 (nit 4) The `src/app.ts` comment on the revisions ports says what they read (`get(number, true)` reads the
  stored JSON an admin-only REST path returns); DEVSPEC section 38 says only a per-language app count is answered.
- [X] T010 (nit 5) API scenarios for a draft language and for no languages at all; the service scenario "No languages"
  also asserts the attention rows and the publish card.
- [X] T011 (nit 6) "Null for English" becomes "null for any language the UI text audit leaves out (English)" in
  `docs/openapi.yaml` and `home.types.ts`.
- [X] T012 (nit 7) T001 above names the port `revisionFiles`, as the code and the plan do.
- [X] T013 (nit 8) `src/app.ts` builds one revisions service for the publish status tool and the Home summary.
- [X] T014 `docs/specs/TESTSPEC.md`: section 45's scenarios and the counts in sections 1 and 42 after the review.
