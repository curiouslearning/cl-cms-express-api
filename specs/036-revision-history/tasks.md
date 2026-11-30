# Tasks: Publish preview, revision history and rollback (spec 036, CLT-220)

Each task is one commit with its scenarios (written first, seen red), its code and its `[X]`. Before each commit:
`npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80%) and `npm run test:db`, one at a time.

## Phase 1: Storage

- [X] T001 Record `rollbackOf` on a revision and answer it everywhere: `revisions.rollback_of` (migration
  `0030_revision_rollback_of` + down), `StartInput.rollbackOf` in the mock and Postgres repositories, `rollbackOf` in
  `Revision` (publish answer, live status) and in `docs/openapi.yaml`'s `Revision` schema; schema head in
  `scripts.db.feature` / `rollback.db.feature`. Scenarios: repository contract (a start with `rollbackOf` keeps it;
  without, null); API (`rollbackOf: null` on publish and live). Spec: FR-010, AC11 (storage). Files:
  `revisions.schema.ts`, `revisions.repository*.ts`, `revisions.service.ts`, `revisions.types.ts`, `drizzle/`,
  `src/shared/db/__tests__/*.db.feature`, `docs/openapi.yaml`, `__tests__/revisions.repository.*`,
  `__tests__/revisions.api.feature`.
- [X] T002 Page the revisions: `findPage({ limit, offset })` → `{ rows, total }` (heads, highest number first) in the
  mock and Postgres repositories. Scenarios: repository contract (empty; first page; second page; offset past the
  end). Spec: FR-004 (storage).

## Phase 2: Service

- [X] T003 Share the check / write / purge / record step: `run(startedBy, rollbackOf, produce)` in
  `revisions.service.ts`; publish becomes a `produce`. No behaviour change, so no new scenario: every spec 032 service
  and API scenario stays green (the refactor's check), and T007's rollback scenarios exercise the second producer.
  `checkReferences` and `writeFiles` leave the service's public interface (only `run` uses them). Spec: FR-008,
  technical note.
- [X] T004 Compare two file sets: pure `revisions.diff.ts` (`diffRevisionFiles(before, after)`). Scenarios in
  `revisions.diff.feature`: never published (all added); no change; language added; language dropped; app added; app
  dropped; title changed; order changed; pack changed; other app field changed; language field / assets changed;
  revision and publishedAt ignored. Spec: AC2, AC3, I5.

## Phase 3: Routes

- [X] T005 History and one revision: service `list(page)` and `get(number, includeJson)`; routes `GET /api/revisions`
  and `GET /api/revisions/:number` (`include=json` admin only); publish's `Location` becomes `/api/revisions/{n}`;
  `listRevisions` and `getRevision` in `docs/openapi.yaml`. Scenarios in `revisions.history.api.feature`: newest first
  with total; paging and bad paging 400; detail without JSON; admin with JSON; editor and contributor 403 with JSON;
  bad number 400; unknown 404; failed revision shows its error code and message but not its internal cause. Spec: AC6,
  AC7, FR-004, FR-005, I11, I12.
- [X] T006 Preview: service `preview()` (snapshot → generate → diff against the live revision's files → drop reasons,
  pack versions, problems, counts, anything to publish); `packVersion` port wired in `src/app.ts`; route
  `GET /api/revisions/preview`; `previewRevision` in `docs/openapi.yaml`. Scenarios (API): first time; no change;
  language added; dropped not-active; dropped no-visible-apps; app title changed; pack version changed; problems
  listed; nothing written or recorded. "Live is a rollback" (AC5) is tested in T007, once rollbacks exist. Spec:
  AC1–AC4, I4, I6–I8.
- [X] T007 Rollback: service `rollback(number, startedBy)` through `run` (restamp, validate, inactive-language
  warnings via the `languages` port); errors `ROLLBACK_TARGET_LIVE`, `ROLLBACK_TARGET_NOT_PUBLISHED`; route
  `POST /api/revisions/:number/rollback` (session → editor → params); `rollbackRevision` (cookieAuth) in
  `docs/openapi.yaml` with the new error codes; contract-test error-code list and a negative scenario for rollback with
  bearer security. Scenarios (API): rollback normal (new number, files restamped, CDN cleared, live says rollback of
  N); missing pack (422, failed revision with rollbackOf); live target 409; failed target 409; during a running publish
  409; retired language restored with a warning; unknown 404; bad number 400; the preview then compares against the
  rollback (AC5). Access (AC13): upload bearer 403 session
  message; anonymous 401; session + bearer 403 session message; contributor-owned bearer gets the session message;
  contributor session gets the role message; each asserts no revision was created. Spec: AC8–AC13, FR-006, FR-007,
  FR-009, I3, I9, I10, I13.

## Phase 4: QA and security findings (2026-11-30)

The independent QA pass (verifier) found no code defect and four test gaps; the security review found nothing
exploitable, one existing CSRF weakness (app-wide, not changed here; reported in the PR) and three informational
items, one of which is hardened below.

- [X] T008 Cover the preview end to end for an app added to or dropped from a published language and for a new app
  order (a book app `crwp:the-cat` next to `ftm` in `en`), and at service level the drop reasons `deleted` and
  draft (`not-active`) and the generator's refusal (422 `V2_INVALID_FILE` naming no revision, recording none). The
  service's `languages` port narrows to what it reads (`code`, `status`). QA finding 1.
- [X] T009 Cover rollback further: the `RESTORED_INACTIVE_LANGUAGE` warnings for a draft language and for one no longer
  in the CMS; the written files equal the target's stored JSON with only `revision` (and the index's `publishedAt`)
  changed, key order kept; the access scenarios also assert the live files are untouched. QA findings 2–4.
- [X] T010 Harden rollback's restamp (defence in depth): only `static/v2/index.json` and
  `static/v2/languages/<code>.json` whose `langCode` matches the path are written back, and a stored set must hold
  exactly one index; otherwise 422 `V2_INVALID_FILE`, recorded as failed. Security review (stored paths written
  unchecked) and QA nit 5.

## Dependencies

T001 → T002 → T003 → T004 → T005 → T006 → T007 (T004 is independent of T001–T003 but kept in order for one queue).
