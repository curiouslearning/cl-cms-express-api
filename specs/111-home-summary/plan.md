# Implementation Plan: Home page summary

**Branch**: `111-home-summary` | **Date**: 2026-12-16 | **Spec**: [spec.md](spec.md)

## Summary

A new read-model feature `src/features/home` serves `GET /api/home/summary` (mount `/api/home`, `signed-in`, no role
guard). Its service reads other features only through ports wired in `src/app.ts`: the languages, each language's
library summary, the UI text audit, every language's app list (one `buildAll`), each list's visible apps' checks
(language assets' `forList`), the publish status, the preview and the live revision's stored files. No table, no
repository, no migration, no MCP tool.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5, Zod 4
**Storage**: none of its own; reads through ports (mock and Postgres alike)
**Testing**: Jest + jest-cucumber: `home.service.feature` (fakes for every port), `home.api.feature` (supertest on the
whole app; runs on mocks in `npm test` and on Postgres in `npm run test:db`), the contract test for `docs/openapi.yaml`
**Constraints**: read-only; one request answers the whole page
**Scale**: N languages (tens); per language one library summary and one library open for the checks

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | `src/features/home/` with `index.ts` (`homeModule(deps)`), routes, service, types; cross-feature reads are ports typed from the other features' `index.ts` exports; the architecture test passes |
| II. Strict types | No `any`; public types in `home.types.ts`; port types reuse the exported types (`LanguageAppList`, `LanguageAssetSet`, `RevisionsService`, `LibrarySummary`, `UiTextsService`) |
| III. BDD, test-first | Service and API scenarios written first and seen red. No repository contract scenarios: the feature has no repository (Complexity Tracking) |
| IV. Validated boundaries | No input (no params, no query, no body); errors thrown as `AppError` by the sources pass through the central handler; the preview's `AppError` becomes `pendingError` |
| V. Typed persistence | No table, no migration |
| VI. Green build | Fast mode per commit; full gates once before the pull request |
| VII. Simplicity | One service function; no cache; no new dependency |
| VIII. Atomic commits | One commit per task below |

## Project Structure

```
src/features/home/
  index.ts              # homeModule(deps): Router; exports HomeDeps and the public types
  home.routes.ts        # GET /summary
  home.service.ts       # createHomeService(deps).summary()
  home.types.ts         # HomeSummary and its parts
  __tests__/
    home.service.feature, home.service.steps.ts
    home.api.feature, home.api.steps.ts
```

`src/app.ts` wires the ports and adds the mount row `{ path: '/api/home', access: 'signed-in', … }`.
`docs/openapi.yaml` gains `/api/home/summary` (`getHomeSummary`) and the `HomeSummary` schemas.

## Response (contract)

```
HomeSummary {
  counts: { languages: { draft, active, retired }, missingAudio, uiTextNotApproved, appsThatCannotPublish }
  attention: {
    appProblems: [{ langCode, appId, title, problems: AppProblem[] }]
    shortChecks: [{ langCode, appId, title, status: 'blocking' | 'check-failed', message }]
    uiText: [{ langCode, displayName, missing, outOfDate }]
  }
  publish: {
    live: { number, publishedAt, publishedBy, rollbackOf, summary: { languageCount, appCount } | null } | null
    running: { number, startedBy, startedAt } | null
    pending: { comparedTo: { number, rollbackOf } | null, summary, anythingToPublish,
               changes: [{ langCode, change, reason, apps }] } | null
    pendingError: { code, message } | null
  }
  languages: [{ code, displayName, status,
                library: { items, missingAudio },
                uiText: { total, approved, draft, missing, outOfDate } | null,
                apps: { published, total },
                checks: { complete, warnings, blocking, noRequirements, checkFailed } }]
}
```

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected |
|---|---|---|
| No repository and no repository contract scenarios (Principle III asks for them per feature) | The feature is a read model with no data of its own, like `activity-library` | A repository with nothing to store |
| The preview and the checks each build the app lists and open libraries | Each source stays the one service its own page reads (SC-002) | Sharing internals across features would break Principle I |
