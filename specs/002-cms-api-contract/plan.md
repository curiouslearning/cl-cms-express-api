# Implementation Plan: CMS API contract

**Branch**: `main` (spec folder `specs/002-cms-api-contract`) | **Date**: 2026-10-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/002-cms-api-contract/spec.md`

## Summary

Publish `docs/openapi.yaml` (OpenAPI 3.1, written in this phase) as the shared REST contract, and bring the
pre-Spec Kit baseline (`168ad31`) into line with it.

1. **Credentials**:
   - mock HTTP sessions (`GET /api/me`, `POST`/`DELETE /api/session`, httpOnly `SameSite=Lax` cookie);
   - bearer personal access tokens with role capping;
   - session-only token and user management;
   - the `X-Mock-User` header in tests only.
2. **Publishing**: a `DeliveryStatus`-shaped publisher port with separate, coalesced rebuild and publish requests,
   and editorial changes scheduling rebuilds.
3. **Manifests**: `publicUrl`, `null` normalisation and the reconciled, protected all-development manifest.
4. **Users and tokens**: removing a user removes their tokens, and new users get the all-development manifest as
   their auto-add default.
5. **Content and slugs**: 409 for demoting a non-production item, trimmed notes, `engine` on reserved engine slugs,
   and a flat `/api/core-slugs`.
6. **Errors and contract**: 413/415 in the error envelope, and an automated check that `docs/openapi.yaml` matches
   the mounted routes and their access levels.

Everything stays on mocks behind the existing ports (D2). Research: [research.md](./research.md). Shapes:
[data-model.md](./data-model.md). SPA mapping: [contracts/spa-cmsapi-mapping.md](./contracts/spa-cmsapi-mapping.md).

## Technical Context

**Language/Version**: TypeScript 6 (strict flags per Principle II) on Node.js ≥ 22, ES modules

**Primary Dependencies**: Express 5, Zod 4 (runtime, unchanged); **new dev-only**: `yaml` (contract test, R12)

**Storage**: in-memory mock repositories (`DATA_SOURCE=mock`); SQLite/Drizzle only for `learners` (unchanged)

**Testing**: Jest + ts-jest + jest-cucumber (Gherkin) + supertest; coverage ≥ 80% global

**Target Platform**: Linux container / any Node 22 host (Cloud Run later)

**Project Type**: web service (REST API)

**Performance Goals**: none new. Mock operations are in-memory; the SPA's polling of `GET /api/publishing` must stay
cheap (a single repository read)

**Constraints**:
- no new runtime dependencies (cookies via Express built-ins plus a small parser);
- deterministic tests (an injected clock and ID/secret generators, an instant mock publisher);
- JSON bodies ≤ 100 kB

**Scale/Scope**: 46 operations in the contract. Touches 6 CMS features, adds 1 feature (`session`), and changes
the shared auth/http code and the composition root

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: still passing.*

| Principle | Status | How this plan complies |
|---|---|---|
| I. Feature-driven | ✅ | Sessions get their own `src/features/session/`. The bearer rule lives in `mcp-tokens`, the allowlist lookup in `users` and reconciliation in `manifests`. Cross-feature needs are ports wired in `src/app.ts` (R3, R7, R9). `src/shared/auth` gets only generic strategy plumbing |
| II. Strict types | ✅ | No flag changes and no `any`. New request inputs come from `z.infer`. Mock records stay hand-typed per the CMS-feature convention in CLAUDE.md (no tables yet) |
| III. BDD, test-first | ✅ | Every task carries its `.feature` scenarios (API + service level for `session`). Red is observed inside the task. Fakes, an injected `now`, `generateId` and `generateSecret`, and no timers |
| IV. Validated boundaries, consistent errors | ✅ (see tracking) | Zod on every new input (sign-in, rebuild request, core-slug body, query filters). 413/415 join the envelope. Singleton resources (`/api/me`, `/api/session`, `/api/publishing`) are justified below |
| V. Typed persistence | ✅ n/a | No schema changes; CMS features remain mock-backed (D2) |
| VI. Green build gate | ✅ | Each task commit passes typecheck, lint and test. The contract check is the last task, so it never runs against a half-migrated tree |
| VII. Simplicity, explicit deps | ✅ (see tracking) | New collaborators are factory deps (`onChange`, `onRemoved`, `defaultAutoAddManifest`, `publicBaseUrl`, strategies). No singletons or event bus. One dev dependency, justified below |
| VIII. Atomic task commits | ✅ | 17 tasks, each sized to be green and revertable on its own (see tasks.md) |

## Project Structure

### Documentation (this feature)

```text
specs/002-cms-api-contract/
├── spec.md
├── plan.md                       # this file
├── research.md                   # R1–R13 decisions
├── data-model.md                 # shapes + port changes
├── quickstart.md                 # curl walkthrough
├── contracts/
│   └── spa-cmsapi-mapping.md     # SPA CmsApi → endpoint table (FR-017)
├── checklists/requirements.md
└── tasks.md
docs/openapi.yaml                 # the normative contract (FR-012)
```

### Source Code (repository root)

```text
src/
├── app.ts                        # mount table {path, access, router}; port wiring; startCms()
├── server.ts                     # strategies composed from env; awaits startCms(); test header only in NODE_ENV=test
├── config/env.ts                 # MOCK_AUTH_DEFAULT_USER removed
├── shared/
│   ├── auth/auth.ts              # createAuthProvider(strategies), credential, requireSession
│   ├── auth/__tests__/auth.service.feature (+ .steps.ts)
│   └── http/
│       ├── cookies.ts            # parse one cookie
│       ├── error-handler.ts      # + 413 / 415
│       └── __tests__/contract.feature (+ .steps.ts)   # openapi ↔ mount table
├── features/
│   ├── session/                  # NEW: routes /api/me + /api/session, service, repository(+mock), strategy
│   ├── mcp-tokens/               # + findByHash/deleteByOwner, mcp-tokens.strategy.ts (bearer)
│   ├── users/                    # + onRemoved, defaultAutoAddManifest, findAllowlisted; test-header strategy; /me moved out
│   ├── publishing/               # port replaced (DeliveryStatus), publishing.fixtures.ts, rebuild/publish requests
│   ├── manifests/                # + manifests.reconcile.ts, publicUrl, null normalisation, onChange
│   ├── content-items/            # 409 demote, trimmed notes, onChange
│   ├── engines/                  # ReservedEngine.engine, /api/core-slugs, onChange
│   └── languages/                # onChange
test/support/
├── test-app.ts                   # test header on, startCms awaited
└── api-steps.ts                  # + steps: sign in with a session cookie, use a bearer token
```

**Structure Decision**: single web-service project. Feature folders follow `src/features/learners/` and the CMS mock
pattern in CLAUDE.md. `session` mirrors the CMS features (repository interface + `.repository.mock.ts`, no Drizzle
schema).

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| Singular resources `/api/me`, `/api/session`, `/api/publishing` (Principle IV says "plural nouns") | Each is a singleton per caller or per system: the caller's identity, the caller's session, the one delivery state. Plural collections would invent ids nobody can list | `/api/sessions/{id}` would expose session ids, which FR-007 forbids. `/api/publishing-states/current` adds a fake collection |
| Dev dependency `yaml` (Principle VII) | The contract check must read `docs/openapi.yaml` reliably (SC-002) | A regex or line parser would break on legitimate YAML (flow maps, quoting), and the check would give false passes |
| `src/app.ts` gains `startCms()` (startup reconciliation), not only mounting (Principle I) | The all-development manifest must exist and be reconciled before serving (FR-025). The composition root is the only place that sees every port | Reconciling inside `createApp` would need a sync API. Reconciling lazily on read hides writes inside GETs |
