# Tasks: Cleanup after the 23 Dec release, API part

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III): scenarios first, seen to fail, then the code. One commit per
task: its code, its tests and its `[X]`.

**Gates**: fast mode before each commit (`npm run typecheck`, `npm run lint`, the touched folders' tests at two
workers); a documents-only commit runs lint, the `env-docs`, `developer-spec.service` and `architecture` tests and
`npm run specs:check`.

## Phase 1: Behaviour

- [X] T001 [US1] A bearer token refused on a manifest's promote or move back leaves one audit entry (FR-001 to FR-005):
  `game-manifests.service.ts` (`tokenRefused`), `game-manifests.routes.ts` (called before the session guard, not
  awaited), the audit log's description in `docs/openapi.yaml`. Scenarios: `game-manifests.states.service.feature` (told
  for each action; an unknown manifest not told; a manifest that cannot be read is a warning),
  `audit-log.states.api.feature` (both entries read back, no token text; a store that never answers does not hold the
  403).

## Phase 2: Living documents

- [X] T002 `docs/specs/TESTSPEC.md` sections 46 and 47 and R-54's coverage; fragment `172-testspec.md`. The counts are
  the stamp's. First, as `specs:check` accepts T001's new scenarios only with this fragment.
- [X] T003 `docs/specs/PRD.md` R-54 and R-55: these refusals are entries; fragment `172-prd.md`.
- [X] T004 `docs/specs/DEVSPEC.md` 39.6 and 40.2, and why `language_app_overrides` stays (section 8's row); fragment
  `172-devspec.md`.

`UISPEC.md` is unchanged. The independent review's findings, if any, become tasks here, one commit each.

## Phase 3: Review findings (28 Dec, approve with nits)

- [X] T005 (L1) `docs/openapi.yaml`: 16 one-line descriptions with an unquoted comma are quoted: YAML cut the text there
  and read the rest as a key. `contract.feature` fails on a key that is not an OpenAPI or JSON Schema keyword.
- [X] T006 (L4) `docs/openapi.yaml`, `AuditEntry.reason`: it is there for a refused entry too, and says which code a refused
  token leaves.
- [X] T007 (L2) Fix T001: `tokenRefused` reads the clock inside its `try`, so it leaves a warning instead of rejecting,
  and the router catches a rejection as Publish does. Scenario: a broken clock leaves a warning
  (`game-manifests.states.service.feature`).
- [X] T008 (L6) `src/shared/auth/auth.ts`: the comment on the roles says what a contributor may do since Git Issue #83.
- [X] T009 (L3) `spec.md` and DEVSPEC 8: what is lost without the rows, the read-only check of the live database that release
  1 of the removal waits for, and what release 1 changes. DEVSPEC 6.2 and 39.6 follow T005 and T007.
- [X] T010 TESTSPEC 31 and the fragment: the scenarios of T005 and T007. The counts are the stamp's.
