# Implementation Plan: Manifest states and promote (API)

**Branch**: `122-manifest-states` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md) | **Issue**: #122

## Summary

Add a `state` column to `game_manifests` (`development` | `qa` | `production`, default `production`), two
session-only editor routes (promotion, demotion), a QA location writer in the content bucket, the rule that Publish
writes only language manifests in QA or Production and then moves those in QA to Production, the rule that a manifest
in QA cannot be changed, and a state-change port for #63. Existing manifests become Production, so what ships keeps
shipping.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. Storage: the
`game_manifests` table (#121) and the content bucket (`repos.contentObjects`). No new dependency.

## Constitution Check

- I (feature-driven): the state, the QA writer and the routes live in `src/features/game-manifests`; Publish asks
  through ports (`isPublishableLanguage` reads the list's manifest state; revisions gets an `onPublished` port). Pass.
- III (tests first): every task writes its scenarios first and sees them fail. Pass.
- IV (boundaries): Zod for the new body and query; errors as `AppError` subclasses. Pass.
- V (persistence): one migration, expand only, with its guarded down. Pass.
- VII (simplicity): no new abstraction beyond the QA writer, which is needed (two callers: promote/move back and
  Publish). Pass.

## Design

### Data

`game_manifests.state text not null default 'production'`, check `state in ('development','qa','production')`. The
default is the migration (existing rows) and the previous image's inserts. New code always sets the state.

### Service (`game-manifests.service.ts`)

- `create` and the language manifest made for a new language (`languageManifest`): `development`. The start-up
  change-over (`game-manifests.adopt.ts`): `production`.
- Every write path (`change`, `writeEntries` → `changeEntries`, `changeLanguageEntries`, `remove`) refuses a manifest
  in QA: 409 `MANIFEST_IN_QA`, checked under the lock.
- `promote(id, expectedVersion, by)`: load; state must be `development`; version check; view with checks; the visible
  games' checks must not be `blocking` or `check-failed` (409 `CROSS_CHECK_FAILED`, `details.games`); at least one
  visible game (422 `NOTHING_TO_PROMOTE`); then under the lock (same version and state as checked, or 409) write the
  QA file and store `qa`; after the commit rewrite the QA index and emit the event.
- `demote(id, expectedVersion, by)`: under the lock, state must be `qa`; remove the QA file; store `development`;
  after the commit rewrite the index and emit.
- `markPublished(refs, by)`: for each manifest a Publish wrote, under the lock, if not `production`: remove its QA
  file, store `production`; then rewrite the index once and emit one event per manifest moved.
- `publishedManifests` carries `state` (the builder puts it on the list's `manifest`).
- Port `onStateChange?(event)`.

### QA location (`game-manifests.qa.ts`)

`createQaLocation({ objects, root, language, slots, listQa, now })`: `write(stored)` builds the manifest's app list
(`assemblePublishedApps`), a one-language snapshot (the language forced `active`, `revision` = manifest version) and
takes the language file of `generateV2Files`, written to `<root>/manifests/<id>.json` (`application/json`,
`Cache-Control: no-cache`); `remove(id)`; `refreshIndex()` writes `<root>/index.json` from the manifests in QA.
`assertQaRoot(root)`: a key-safe path not inside `static/v2`. Storage errors → 503 `SERVICE_UNAVAILABLE`.

### Publish

- `isPublishableLanguage` (v2-publish): also `entry.apps.manifest?.state !== 'development'`.
- revisions: drop reason `manifest-in-development` (active language, manifest in Development); `onPublished?(manifests,
  by)` called after a publish (not a rollback) is recorded; its failure is logged.
- app.ts: `onPublished: (refs, by) => gameManifests.markPublished(refs, by)`; `qaRoot` option of `buildCms`
  (default `static/qa`).

### Routes and contract

`POST /api/game-manifests/:id/promotion` and `/:id/demotion`: `requireSession()`, `requireRole(EDITOR_ROLES)`, body
`{ expectedVersion? }`, 200 with the manifest. OpenAPI: both operations (`cookieAuth`, `x-roles: [admin, user]`),
`state` on `GameManifestSummary`, `state` query on the list, the new codes, the new drop reason.

### MCP

`game_manifests_list` gains the `state` filter and every summary `state`; no new tool (count unchanged).

## Project Structure

```
src/features/game-manifests/
  game-manifests.schema.ts        # + state
  game-manifests.types.ts         # + GAME_MANIFEST_STATES, state on the summary, ManifestStateChange
  game-manifests.qa.ts            # new: the QA location
  game-manifests.service.ts       # promote, demote, markPublished, MANIFEST_IN_QA, initial states
  game-manifests.routes.ts        # + promotion, demotion
  game-manifests.validation.ts    # + state filter, promotion body
  game-manifests.repository*.ts   # + state filter
  mcp/                            # + state
  __tests__/game-manifests.states.api.feature, game-manifests.qa.service.feature, …
src/features/v2-publish/v2-publish.generate.ts      # publish rule
src/features/language-apps/                          # state on PublishedManifest and the list's manifest
src/features/revisions/                              # drop reason, onPublished
src/app.ts                                           # wiring, qaRoot
drizzle/0039_game-manifest-state.sql (+ down; 0038 until #63 took that number)
docs/openapi.yaml, docs/game-developer-spec/parent-app-contract.md, docs/mcp-tools.md, docs/specs/*
```

## Complexity Tracking

None.
