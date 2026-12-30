# Implementation Plan: Review assignments and checklists

**Branch**: `62-review-assignments` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md) | **Issue**: #62

This plans slice 1 in full, under the answers George accepted on 30 Dec 2026, and slices 2 to 4 in outline.

## Summary

A new feature, `src/features/review-assignments`, keeps assignments and their checks in two tables. An answer calls the
library's reviews service (#40) in the same unit of work, so the state and the answer are stored together or not at all.
Progress and due state are worked out from the checks and the date, never stored. REST, three MCP tools and two web
screens sit on one service.

## Technical Context

**Language/Version**: TypeScript 5 strict, Node 22. **Dependencies**: Express 5, Zod 4, Drizzle; none added.

**Storage**: PostgreSQL 16, two new tables (migration `0049_review-assignments`) and their mock.

**Testing**: Jest and jest-cucumber, `test:db`; each rule once, at the lowest layer (TESTSPEC 2.1).

**Scale/Scope**: at most 500 assets an assignment, a few checks each; tens of open assignments.

**Web**: React and MUI as today, no new library; both screens load on demand.

## Constitution Check

- I: a feature of its own; library, users and languages are ports wired in `src/app.ts`. Pass.
- II, IV: record types from the schema, input from Zod, `AppError` subclasses; no new error code
  (`REVIEW_CONTENT_CHANGED` and `CONFLICT` exist). Pass.
- III: rules in a service feature, storage in a repository contract (mock and Postgres), wiring in API and MCP features.
  Pass.
- V: expand-only migration with its guarded down in the same commit. Pass.
- VII: no template engine, scheduler or notification layer. Pass.
- VIII: one commit per task. Checked again after the design: no change.

## Research (decisions)

- **Answers write #40's history, they do not replace it.** Alternative: a state of the assignment's own, copied on
  completion. Two truths, and a problem would reach the library only at the end.
- **One unit of work, one connection.** `ReviewsRepository.add` opens its own transaction today, and `ReviewsService.add`
  reads the asset, the version and the marker through the pool before it. Called inside a unit, those reads would each
  need a second connection, and as many answers at once as the pool has connections (`PG_POOL_MAX`) would block each
  other. So T001 splits the service's `add` in two: `prepare` does every read and check and opens nothing; `store` only
  inserts, and takes an optional `UnitHandle` (`src/shared/data/unit-of-work.ts`). An answer prepares first, then opens the
  unit, which holds only the review's insert and the answer, both on the unit's transaction. Alternative: review first,
  answer second, without a unit; a failure between them leaves a state whose check is still open, and the retry doubles
  the history entry.
- **What the split leaves open**: an edit or a new recording can land between the check and the insert, as in #40. The
  entry then holds the marker that was checked, so the state shows as changed, or belongs to the earlier recording version.
- **Lock order**: language row, asset row, the review's advisory lock (all as #40 takes them), then the assignment row.
  Cancelling and reassigning take the assignment row only; deleting a language takes the language row first.
- **The answer is decided under the assignment row's lock**: the repository reads `reviewer_id` and `cancelled_at` again
  there and refuses (`not-reviewer`, `cancelled`), which undoes the unit and its review. The service's earlier check only
  gives a quick answer.
- **Creating locks the language** (`lockLanguageForShare`, as #40's writes do) in the transaction that stores the
  assignment and its checks, so a language deleted meanwhile leaves none behind: outcome `no-language`, answered 404.
- **Checks are stored at creation**, so progress is a count and needs no library read. What the current recording is, is
  read when an item is opened and checked again in the answer.
- **A selection, not a list of ids**: the web and MCP send kind, state and range; the service resolves it in the library
  list's order. A 500-id body and row checkboxes in the library are not needed for "words 1 to 200".
- **Reviewer by user id** (`users.id`, kept for life), shown through a port of its own, `people(ids)`, over
  `repos.users.findByIds`: the existing `UsersById` port has no role, and the assignment says whether the person can
  still review.
- **Read tools are `requires: read`** (the registry ties that to `readOnlyHint`), so names are hidden per caller, as in
  `library_list_reviews`.
- **Due date without a time**, compared in UTC with the injected clock. A reviewer west of UTC sees Overdue some hours
  early.

## Data and contract

[data-model.md](data-model.md), [contracts/review-assignments.md](contracts/review-assignments.md).

## Project Structure

```text
src/features/review-assignments/
  index.ts, review-assignments.library.ts                        # what it asks of the library services
  review-assignments.{routes,service,repository,repository.mock,repository.postgres}.ts
  review-assignments.{schema,types,validation}.ts
  mcp/review-assignments.tools.ts
  __tests__/review-assignments.{service,repository,api,mcp,lock.db}.*
src/features/library/library.reviews.{repository,repository.mock,repository.postgres,service}.ts   # add() in a unit
src/features/audit-log/audit-log.record-types.ts                 # the record kind `review-assignment`
src/shared/data/repositories.ts, src/shared/db/{schema,copy/copy-plan}.ts, src/app.ts
drizzle/0049_review-assignments.sql, drizzle/down/, docs/{openapi.yaml,migrations.md,content-copy.md,mcp-tools.md}
```

No fixtures: the mock starts empty and `db:seed` adds no assignments, as with #40's reviews.

Web (cl-cms-react-app): `src/features/review-assignments/` (list S42, checklist S43), `src/shared/api/{http,mock}`,
`src/app/{routes.tsx,layout/SideNav.tsx}`, the audit log's kinds of record. `/review` stays the outside reviewer's page.
S40 (worklist) and S41 (groups) are taken by open branches: check the ids again when the work starts.

## Merging

- `0048_groups` (#65) merges first. If it has not, wait: the migration numbers must follow each other. If another
  migration takes 0049, generate this one again under the next number; never edit an applied one.
- The API releases before the web.

## Slices 2 to 4 in outline

- **2, games**: an append-only `game_reviews` table keyed by the language pack version, a `label` and number on checks
  in place of an asset, playing through the existing previews. One migration. Needs Q6 and Q7.
- **3, re-record**: `toRecord()` of the library also returns items whose served recording is `problemFound`, with a
  `reason`; the worklist, its tool and its page show it. No migration. Needs Q4.
- **4, outside reviewers**: routes under `/api/review` on the same service, `/api/review/assets` narrowed to assigned
  items (R-59), the board's reviewer page. No migration expected. Needs reviewers switched on.

## Complexity Tracking

None.
