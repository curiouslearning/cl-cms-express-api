# Implementation Plan: Public phonics audio

**Branch**: `011-public-phonics-audio` | **Date**: 2026-10-14 | **Spec**: [spec.md](spec.md)

**Input**: [spec.md](spec.md); cross-project contract [contracts/app-management-contract.md](contracts/app-management-contract.md)
§5 (v3); the API as implemented: [contracts/public-audio-api.md](contracts/public-audio-api.md)

## Summary

The phonics feature gains two public routers mounted at `/api/public/graphemes` and `/api/public/words` (access
`public`, `anyOrigin`), which reuse the media layer's sound/word reads (same 404 rules as the signed-in routes) and
answer with the stored type, `Cache-Control: no-cache` and a strong SHA-256 `ETag`; Express's own freshness check
turns a matching `If-None-Match` into 304. The phonics service maps every `Sound` and `Word` with a
`publicAudioUrl` built from a `base` origin passed in by the routes, computed by one shared function
(`publicBaseOf`, moved from the apps routes to `src/shared/http/public-base.ts`) from `PUBLIC_API_BASE` or the
request. The apps Ajv registers `x-cms-source` as an annotation keyword. No tables, migrations or dependencies change.

## Technical Context

**Language/Version**: TypeScript 6 on Node.js ≥ 22 (ES modules)

**Primary Dependencies**: Express 5, Zod 4, Ajv 8 (existing); `node:crypto` for the ETag; no new dependency

**Storage**: unchanged (PostgreSQL 16 or mocks); audio bytes in the object store (memory, local or GCS driver)

**Testing**: Jest + jest-cucumber + supertest; `npm test` (mocks), `npm run test:db` (Postgres)

**Target Platform**: Node server (Cloud Run when deployed)

**Project Type**: web service (REST API)

**Performance Goals**: files ≤ 5 MB served whole; a 304 sends no body

**Constraints**: contract §5 behaviour; any-origin CORS without credentials; driver-independent ETag

**Scale/Scope**: 2 public operations, 2 response fields, 1 Ajv keyword, 1 shared helper

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Feature-Driven | Public routers live in `src/features/phonics/`; `app.ts` only mounts them; `publicBaseOf` is generic HTTP infrastructure in `src/shared/http/` (no business logic); no cross-feature import | PASS |
| II. Strict Types | `Sound`/`Word` types gain `publicAudioUrl: string \| null`; params parsed with the existing Zod schemas; no `any` | PASS |
| III. BDD, test-first | New scenarios in `phonics.api.feature` (public audio, CORS, ETag/304, 404/400, rate limit, local and GCS drivers, `publicAudioUrl`), `phonics.service.feature`, `apps.json-schema.service.feature`, `apps.api.feature`; Red first in every task | PASS |
| IV. Validated boundaries | Ids parsed with `z.uuid()`; errors via `NotFoundError`/Zod → central handler | PASS |
| V. Typed persistence | No schema change, no migration | PASS |
| VI. Green build | typecheck, lint, test:coverage ≥ 80 %, test:db and build at each task commit | PASS |
| VII. Simplicity | No new dependency; Express's built-in freshness check is reused | PASS |
| VIII. Atomic commits | 3 tasks, one commit each (a 4th, the FTM 2.1.0 seed re-sync, is added when ftm-cms publishes) | PASS |

Post-design re-check: PASS.

## Project Structure

### Documentation (this feature)

```text
specs/011-public-phonics-audio/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md  tasks.md
├── contracts/app-management-contract.md   # cross-project contract v3 (copy)
├── contracts/public-audio-api.md          # the API as implemented (for cl-cms-app and ftm-cms)
└── checklists/requirements.md
```

### Source Code (repository root)

```text
src/shared/http/public-base.ts                # publicBaseOf(req, PUBLIC_API_BASE) (moved from apps.routes.ts)
src/features/apps/apps.json-schema.ts         # + addKeyword({ keyword: 'x-cms-source' })
src/features/apps/apps.routes.ts              # uses the shared publicBaseOf
src/features/phonics/
  index.ts                                    # + publicGraphemeAudio, publicWordAudio routers, path constants, publicApiBase
  phonics.routes.ts                           # + createPublicGraphemeAudioRouter / createPublicWordAudioRouter; base(req)
  phonics.service.ts                          # toSound/presentWords add publicAudioUrl from `base`
  phonics.types.ts                            # Sound.publicAudioUrl, Word.publicAudioUrl
src/app.ts                                    # two public, anyOrigin mounts; phonics gets publicApiBase
docs/openapi.yaml                             # two operations, new fields, risk
env.README.md                                 # PUBLIC_API_BASE also bases publicAudioUrl
test/support/test-app.ts, api-steps.ts        # object-store driver option, public file steps
test/support/fake-gcs-bucket.ts               # the GCS fake, shared with the driver's own tests
```

**Structure Decision**: extend the existing `phonics` and `apps` features; no new feature folder.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Public audio by link (accepted MVP risk) | Contract §5: the game fetches audio without the CMS session | Signed URLs or tokens are not in the contract; ids are random UUIDs, as for public contents |
