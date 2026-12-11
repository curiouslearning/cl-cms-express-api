---
description: "Tasks for spec 085, MCP read-only publish status (API)"
---

# Tasks: MCP read-only publish status (API)

**Issue**: [#85](https://github.com/curiouslearning/cl-cms-express-api/issues/85)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/revisions_get_status.md](contracts/revisions_get_status.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `085-mcp-publish-status` from `origin/develop` (`2cc80f2`).

**Tests**: MANDATORY (constitution Principle III). Each task writes its scenarios first and sees them fail (red).

## Format: `[ID] [P?] [Story] Description`

## Commits (constitution Principle VIII)

- One task = one commit: its code, its tests and its `[X]` here.
- Subject `<type>(085-mcp-publish-status): <TaskID> <summary>`; body `Spec: specs/085-mcp-publish-status/tasks.md#<TaskID>`
  and `Gates (fast mode): <what was run>`.
- Fast mode (the user asked for it): before each commit `npm run typecheck`, `npm run lint` and the tests of the files
  the commit touches. At the end of the branch: `npm run typecheck`, `npm run lint`, `npm run test:coverage` in full.
  `npm run test:db` needs Postgres, which this machine lacks: it is not run here and must run before merge.

---

## Phase 1: Spec

- [X] T001 Spec artifacts in `specs/085-mcp-publish-status/`, one `docs(085-mcp-publish-status)` commit.

## Phase 2: Foundation

None: the tool reuses the revisions service and the MCP registry unchanged.

## Phase 3: User Stories 1, 2 and 3 - the tool (P1, P2, P1)

**Goal**: `revisions_get_status` answers the live revision, the running publish, each language's live entry and
pending change, and the preview's summary and problems, optionally for one language; no email; no write tool added.

**Independent Test**: `npx jest src/features/revisions/__tests__/revisions.mcp.api.steps.ts src/features/mcp/__tests__/mcp.contract.steps.ts`.

One task: the contract test fails for a registered tool without a catalogue entry and a tagged scenario, so the tool,
its scenarios, its wiring and its catalogue entry cannot be green apart.

- [X] T002 [US1] [US2] [US3] Write `src/features/revisions/__tests__/revisions.mcp.feature` (tagged
  `@tool:revisions_get_status`: listed read-only for an upload token; nothing published → `live` null and the pending
  part equals `GET /api/revisions/preview`; after "an admin publishes the language "en" with the app "ftm"" the live
  fields match `GET /api/revisions/live`, `publishedBy.role` is `admin` with the admin's user id and no
  `@curiouslearning.org` text anywhere in the result, `en` lists `ftm::en`; a new language pack version makes `en`'s
  `pending.change` `changed`; `{"language":"EN"}` narrows to `en`; unknown language `NOT_FOUND` naming
  `languages_list`; malformed or extra input `VALIDATION`) and its `revisions.mcp.api.steps.ts`
  (`bindMcpFeature`); see it fail. Then add `src/features/revisions/mcp/revisions.tool-schemas.ts` and
  `src/features/revisions/mcp/revisions.tools.ts` (`revisionsTools({ service, personOf, languageExists })`, FR-001 to
  FR-008; a preview `AppError` becomes `pendingError`), export them from `src/features/revisions/index.ts`, wire them
  in `src/app.ts` (one deps object for the route and the tool, one shared `createV2Validator()`; `personOf` from
  `repos.users.findByEmail`, `languageExists` from `repos.languages.findByCode`; registered after `developer_spec_get`),
  and add the catalogue entry (a "Publish status" section) to `docs/mcp-tools.md` (FR-009).

## Phase 4: Living documents (one commit each)

- [X] T003 [P] `docs/specs/DEVSPEC.md`: section 25.5 (the tool and its ports), section 28.2 (an upload token sees 26
  tools, 24 read), section 28.5 (55 tools, the order, the table row, the totals 25 read, 2 upload, 28 edit), the
  header's status and date, a change-log line.
- [X] T004 [P] `docs/specs/PRD.md`: R-38 names the publish status read; R-33's "Built in" column adds MCP; status,
  date, change-log line.
- [X] T005 [P] `docs/specs/TESTSPEC.md`: the revisions section lists `revisions.mcp.feature` with its scenario count
  (R-32, R-33, R-38); section 27's catalogue count (55); status, date, change-log line.

## Phase 5: QA findings (independent QA pass after T005)

- [X] T006 Spec-folder drift (QA medium): `spec.md` FR-002, FR-003, FR-004, FR-006, US1 scenarios 2 and 3 and the edge
  cases, `contracts/revisions_get_status.md` and `data-model.md` name the fields the tool returns (`finishedAt`,
  `startedAt`, `warnings`, `pendingChange`, `pending.changes`), the not-found rule of T007 and the read-consistency
  note.
- [X] T007 Missing scenarios and two low findings (QA): write
  `src/features/revisions/__tests__/revisions.tools.service.feature` and its `revisions.tools.service.steps.ts`
  (the tool on a fake service): the preview's 422 `V2_INVALID_FILE` gives `pending` null and `pendingError`, the live
  part still answered; any other preview error is `INTERNAL`; a removed publisher is `active: false`, an unknown email
  null, a running publish's starter a person, and no `@` anywhere in the result; `language` narrows `languages`,
  `pending.changes` and `pending.problems`; a live language deleted from the CMS is answered by code (`dropped`), and a
  code found nowhere is `NOT_FOUND`. Red first, then in `src/features/revisions/mcp/revisions.tools.ts` check the
  language after the reads (NOT_FOUND only when not in the CMS, not live and not in the pending changes). In
  `docs/mcp-tools.md` note the not-found rule, the read-consistency window and that each call runs a full preview.

- [X] T008 `docs/specs/DEVSPEC.md` section 25.5: T007's not-found rule (a live or pending language is answered by code);
  version v0.3 kept (same pull request), date, change-log line.
- [X] T009 `docs/specs/TESTSPEC.md` section 24: `revisions.tools.service.feature` (6 scenarios, R-32, R-33, R-38) and
  the count (142); change-log line.

## Dependencies

T001 → T002 → T003, T004, T005 (any order) → T006 → T007 → T008, T009.

## Parallel Example

T003, T004 and T005 touch different files and can be written at once; they still land as three commits.

## Implementation Strategy

T002 is the MVP and the whole behaviour; the documents follow. UISPEC is not affected (no screen changes).

## Notes

- Checkpoints are agent self-checks, not human review stops.
