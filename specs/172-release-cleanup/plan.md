# Implementation Plan: Cleanup after the 23 Dec release, API part

**Branch**: `172-release-cleanup` | **Date**: 2026-12-28 | **Spec**: [spec.md](spec.md)

## Summary

The manifests service gets `tokenRefused(action, id, actor)`: it reads the manifest and tells the `onStateChange` port
of a refused move, which `buildCms` already records in the audit log. The router calls it, without awaiting it, before
the session guard of the two state routes, as the revisions router does for Publish and rollback. The table
`language_app_overrides` stays (spec.md, Findings).

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5
**Storage**: unchanged; no migration (the next free number, 0044, is not taken)
**Testing**: Jest + jest-cucumber; service scenarios with fakes, API scenarios on mocks and Postgres
**Constraints**: the 403 never waits for the entry; no change to any answer

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | Only `game-manifests` changes; the audit log is reached through its existing port |
| II. Strict types | `ManifestStateMove` already fits; no new type |
| III. BDD, test-first | The service rule and the wiring are written first and seen to fail |
| IV. Validated boundaries | The path parameter goes through `gameManifestParamsSchema`; errors unchanged |
| V. Typed persistence | No schema change. Dropping the table now would break expand/contract, so it is not done |
| VI. Green build | Fast mode per commit; CI on the pull request |
| VII. Simplicity | No new dependency, port or table; the revisions router's pattern |
| VIII. Atomic commits | One commit per task |

## Project Structure

```
src/features/game-manifests/game-manifests.service.ts     # tokenRefused
src/features/game-manifests/game-manifests.routes.ts      # logTokenRefusal before sessionOnly
src/features/game-manifests/game-manifests.types.ts       # the comment on ManifestStateMove
src/features/game-manifests/__tests__/game-manifests.states.service.{feature,steps.ts}
src/features/audit-log/__tests__/audit-log.states.api.feature
docs/openapi.yaml                                         # the audit log's description
docs/specs/{PRD,DEVSPEC,TESTSPEC}.md and docs/specs/changes/172-*.md
```

## Complexity Tracking

None.
