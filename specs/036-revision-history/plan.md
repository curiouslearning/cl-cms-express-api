# Implementation Plan: Publish preview, revision history and rollback

**Branch**: `claude/clt-220-revisions-5de847` | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-220](https://curiouslearning.atlassian.net/browse/CLT-220) (stage: Manifest v2 release, epic CLT-198)

## Summary

Extends `src/features/revisions/` (spec 032). The `revisions` table gets a nullable `rollback_of` column (migration
`0030_revision_rollback_of`, expand only). The service's publish is split into a shared **run** step ("take the slot →
produce the files → check references → write under the fence → purge → record") that takes a *produce* function:
publish produces from a CMS snapshot through the generator; rollback produces the target's stored files restamped with
the new number and time. A pure `revisions.diff.ts` compares two file sets (parsed JSON, keyed by language code and app
id). New routes: `GET /api/revisions` (paged heads), `GET /api/revisions/preview`, `GET /api/revisions/:number`
(`?include=json` admin only) and `POST /api/revisions/:number/rollback` (session → editor → params, like publish).

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22, ES modules
**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM (`pg`). No new dependency. Uses `@/features/v2-format`,
`@/features/v2-publish`, `@/features/language-apps` (types), `@/features/languages` (type) through their `index.ts`.
**Storage**: PostgreSQL 16, `revisions.rollback_of integer null`; content bucket through `contentObjects` (spec 027).
**Testing**: Jest + jest-cucumber: diff, service, repository contract (mock + Postgres), API, access, contract test.
**Project Type**: web service
**Performance Goals**: history reads heads only (no `files`), one count query; preview = one snapshot load + generate +
one live-revision read + one pack lookup per changed pack.
**Constraints**: rollback session-only; preview writes nothing and records nothing.
**Scale/Scope**: ~600 lines of source, 1 migration, 2 new Gherkin features, additions to 5 existing ones.

## Constitution Check

| Principle | Check |
| --- | --- |
| I. Feature-driven | All in `src/features/revisions/`. New ports in the service deps: `languages` (find all, for the restore warning) and `packVersion(id)`, wired in `src/app.ts` from the languages and content-items repositories. ✅ |
| II. Strict types | `RevisionRecord` stays `$inferSelect` (gains `rollbackOf`); query/params from `z.infer`; public types in `revisions.types.ts`. ✅ |
| III. BDD, test-first | Each task writes its scenarios first and sees them red. Diff rules as a pure feature; AC12/AC13 as API scenarios. ✅ |
| IV. Validated boundaries | `:number`, `limit`, `offset`, `include` parsed with Zod; refusals are `AppError`s (`NotFoundError`, `CodedConflictError`, `ForbiddenError`); 201 + `Location` on rollback. ✅ |
| V. Persistence | Generated migration + guarded down (`-- guard: column revisions.rollback_of`); nullable column (expand); mock and Postgres pass the same contract. ✅ |
| VI. Green build | typecheck, lint, test:coverage, test:db before every task commit. ✅ |
| VII. Simplicity | No new dependency, no new table; the diff is one pure module; publish and rollback share one run step. ✅ |
| VIII. Atomic commits | 7 tasks, each green on its own. ✅ |

## Project Structure

```text
specs/036-revision-history/ spec.md plan.md research.md data-model.md quickstart.md contracts/revisions-api.md tasks.md
src/features/revisions/
  revisions.schema.ts            # + rollbackOf
  revisions.repository.ts        # StartInput.rollbackOf; + findPage
  revisions.repository.mock.ts / .postgres.ts
  revisions.service.ts           # run(producer) shared; publish; rollback; preview; list; get
  revisions.diff.ts              # NEW: diffRevisionFiles(before, after, context) (pure)
  revisions.routes.ts            # + GET /, GET /preview, GET /:number, POST /:number/rollback
  revisions.validation.ts        # + revisionNumberParams, revisionListQuery, revisionDetailQuery
  revisions.types.ts             # + rollbackOf, RevisionListItem, RevisionDetail, RevisionPreview, change types
  revisions.errors.ts            # + rollback refusals
  __tests__/revisions.diff.feature/.steps.ts             # NEW
  __tests__/revisions.history.api.feature/.steps.ts      # NEW (history, detail, preview, rollback)
  __tests__/revisions.access.api.feature                 # + rollback session-only outline (AC13)
  __tests__/revisions.repository.feature/.contract.ts    # + rollbackOf, findPage
  __tests__/revisions.service.feature/.steps.ts          # + shared run, rollback, preview units
drizzle/0030_revision_rollback_of.sql (+ meta), drizzle/down/0030_revision_rollback_of.sql
src/shared/db/__tests__/rollback.db.feature, scripts.db.feature   # head → 0030
src/app.ts                       # wire languages + packVersion
docs/openapi.yaml                # 4 operations, schemas, error codes
src/shared/http/__tests__/contract.feature/.steps.ts  # rollback negative scenario; error code list
test/support/api-steps.ts        # steps for previews, history, rollbacks
```

## Complexity Tracking

None.
