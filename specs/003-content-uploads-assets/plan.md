# Implementation Plan: Content uploads and assets

**Branch**: `003-content-uploads-assets` | **Date**: 2026-10-02 | **Spec**: [spec.md](./spec.md)

## Summary

Add the three content uploads as one multipart `POST /api/content-items`.
- The file streams to a temporary file with busboy (200 MB, never buffered whole), and is then stored through a new
  `ObjectStore` port (in-memory / local directory).
- The POC's reservation, settings and contributor rules apply, along with versioning, all-development reconciliation,
  a scheduled rebuild and the uploader's auto-add.
- An `Idempotency-Key` header is claimed before the body is read.

Serve icons at `GET /api/content-items/{id}/icon`. Add previews:
- `POST /api/content-items/{id}/previews` returns a token-scoped entry URL;
- `GET /api/previews/{token}/{*path}` serves the package, extracted in memory with fflate, inside a CSP sandbox.

Seed every mock item with a real tiny ZIP (and lang icons) so every screen and every preview works. Research:
[research.md](./research.md); shapes: [data-model.md](./data-model.md).

## Technical Context

**Language/Version**: TypeScript 6 (strict), Node.js ≥ 22, ES modules

**Primary Dependencies**: Express 5, Zod 4. **New runtime**: `busboy` (multipart streaming) and `fflate` (ZIP).
**New dev**: `@types/busboy`

**Storage**: mock repositories; blobs in `ObjectStore` (memory in tests, `OBJECT_STORE_DIR` in development)

**Testing**: Jest + jest-cucumber + supertest (multipart via supertest `.attach()` / `.field()`)

**Target Platform**: Node 22 server

**Project Type**: web service

**Performance Goals**: uploads stream at disk speed; preview extraction is cached per ZIP set (LRU 8)

**Constraints**:
- no whole-file buffering on the HTTP path (SC-003);
- deterministic fixtures (fixed ZIP mtimes, no randomness in assertions);
- preview isolation (R7)

**Scale/Scope**: 6 new operations; touches content-items, engines, manifests and users (auto-add lookup); adds the
`previews` feature and `src/shared/storage`, plus `src/shared/http/multipart.ts`

## Constitution Check

| Principle | Status | Notes |
|---|---|---|
| I. Feature-driven | ✅ | Upload rules live in content-items, previews in a new `previews` feature, and blob I/O in `src/shared/storage` (infrastructure only). Engines, languages, manifests and users are reached through ports wired in `app.ts` |
| II. Strict types | ✅ | Multipart fields are parsed with Zod (a `z.object` over the field map). No `any`; busboy events are typed via `@types/busboy` |
| III. BDD | ✅ | Every task carries API and/or service scenarios; uploads are exercised through supertest multipart |
| IV. Validated boundaries | ✅ | All fields, files (magic bytes, sizes), headers (`Idempotency-Key`) and params are validated. 413/415/409 are in the envelope |
| V. Typed persistence | ✅ n/a | No Drizzle changes |
| VI. Green gate | ✅ | Each task is green on its own; the contract test stays green because each task updates `docs/openapi.yaml` only when it mounts the route (the docs commit adds the paths, see below) |
| VII. Simplicity | ⚠️ justified | Two runtime dependencies (see Complexity Tracking) |
| VIII. Atomic commits | ✅ | 12 tasks |

**Contract sequencing**: the docs commit adds the new operations to `docs/openapi.yaml`, but the contract test
(002 T016) requires mounted == documented at every commit. So the docs commit records them under
`x-planned-paths` (an extension key the test ignores), and each task that mounts a route moves its path into
`paths`. Nothing documented is unmounted at any commit.

## Project Structure

```text
src/shared/storage/object-store.ts              # port + memory + local-dir implementations
src/shared/storage/__tests__/object-store.service.feature (+ .steps.ts)
src/shared/http/multipart.ts                    # busboy → temp files, limits, cleanup
src/shared/http/__tests__/multipart.service.feature (+ .steps.ts)
src/features/content-items/
  content-items.blobs.ts                        # deterministic fixture ZIPs + PNG icons
  content-items.uploads.ts                      # upload service (rules R5/R6)
  content-items.claims.repository.ts (+ .mock)  # idempotency claims
  content-items.routes.ts                       # + POST / (multipart), GET /:id/icon, POST /:id/previews → previews port
src/features/previews/                          # previews.service/routes/repository(+mock)/extract.ts/html.ts
src/features/engines/                           # + upsertEngine/upsertCore/findCore
src/features/manifests/                         # + addDevelopmentEntry (no onChange)
src/app.ts, src/server.ts, src/config/env.ts    # wiring; OBJECT_STORE_DIR
```

**Structure Decision**: previews are a feature of their own (their own routes under `/api/previews`, and their own
repository). The preview-creation route lives under content-items, because it is a sub-resource of an item, and calls
the previews service through a port.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| Runtime dependency `busboy` | Streaming multipart parsing with limits (FR-001/002) | Express has none. multer adds a layer and buffers by default. A hand-written parser is security-sensitive |
| Runtime dependency `fflate` | Reading uploaded ZIPs for preview, and writing fixture ZIPs | Hand-rolled ZIP parsing is risky (zip bombs, traversal). It is what the POC used |
| `x-planned-paths` in `docs/openapi.yaml` during 003 | Keeps the contract test green per commit while the docs commit already shows reviewers the full surface | Adding paths only per task hides the planned contract from review; adding them all at once breaks the gate |
| Public routes `/api/previews/{token}/…` | Sandboxed preview documents cannot send the session cookie (R7); the token is the capability | Cookie-authenticated same-origin previews let uploaded JavaScript act as the viewer |
