# Implementation Plan: Phonics (graphemes, phonemes, sounds, words) with media

**Branch**: `009-phonics` | **Date**: 2026-10-13 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/009-phonics/spec.md`; contract
[contracts/graphemes-words-contract.md](contracts/graphemes-words-contract.md) (v1, authoritative)

## Summary

A new `phonics` feature owns five tables (graphemes, phonemes, grapheme_sounds, words, word_segments) behind one
repository port with a mock and a Postgres implementation that pass the same contract scenarios. Its service enforces
every reference rule (no foreign keys) with atomic repository outcomes, its routes implement contract v1 under
`/api/graphemes`, `/api/phonemes` and `/api/words`, including multipart file `PUT` and authenticated binary `GET`.
Two ports are wired in `app.ts`: phonics asks "does this language exist?", languages asks "how many phonics items
does this language have?". The object store gains a GCS driver selected by `OBJECT_STORE_DRIVER`. The base seed adds
English a–z; `npm run db:seed:ftm` loads the FTM English tiles, words and audio into the local database.

## Technical Context

**Language/Version**: TypeScript 6 on Node.js ≥ 22 (ES modules)

**Primary Dependencies**: Express 5, Zod 4, drizzle-orm 0.45.3 / pg 8.23.0, busboy; new: `@google-cloud/storage`
8.3.0 (research R7)

**Storage**: PostgreSQL 16 (local) or in-memory mocks; files in the object store (local disk or GCS)

**Testing**: Jest + jest-cucumber + supertest; `npm test` (mocks), `npm run test:db` (Postgres)

**Target Platform**: Node server (Cloud Run when deployed), developer machines

**Project Type**: web service (REST API)

**Performance Goals**: lists of ≤ a few hundred rows per language answered in one round of queries per table

**Constraints**: no DB foreign keys; contract v1 exactly; no native builds; deploy env files unchanged (local driver)

**Scale/Scope**: 1 feature, 5 tables, 22 operations, 1 driver, 1 seeder

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Feature-Driven | Everything in `src/features/phonics/`; languages and phonics talk through ports wired in `app.ts`; the GCS driver and its config are shared infrastructure (`src/shared/storage`, `src/config`); the db command map composes public exports only | PASS |
| II. Strict Types | Records are `$inferSelect`; inputs `z.infer`; the GCS port is typed, no `any` | PASS |
| III. BDD, test-first | `phonics.api.feature` (every route and status), `phonics.service.feature`, `phonics.repository.feature` (mock + Postgres), seeder and driver scenarios; Red first in every task | PASS |
| IV. Validated boundaries | Params, query, bodies, multipart part type, env (`OBJECT_STORE_DRIVER`, `GCS_CMS_BUCKET`, `FTM_SOURCE_DIR`) parsed with Zod; errors via `AppError` | PASS |
| V. Typed persistence | Drizzle schema + generated migration `0010_phonics`; access only in the repository; raw SQL none | PASS |
| VI. Green build | Every task commit passes typecheck, lint, test:coverage ≥ 80 % and test:db | PASS |
| VII. Simplicity | One port for one feature; GCS dependency justified below; lazy import keeps it off the mock path | PASS (see Complexity Tracking) |
| VIII. Atomic commits | 12 tasks, one commit each | PASS |

Post-design re-check: PASS.

## Project Structure

### Documentation (this feature)

```text
specs/009-phonics/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md  tasks.md
├── contracts/graphemes-words-contract.md     # the cross-project contract v1 (copy, unchanged)
└── checklists/requirements.md
```

### Source Code (repository root)

```text
src/features/phonics/
  index.ts                         # phonicsModule(deps) → { graphemes, phonemes, words, countForLanguage }; seedFtm; exports
  phonics.schema.ts                # 5 tables
  phonics.repository.ts            # PhonicsRepository port, records, outcomes, comparators
  phonics.repository.mock.ts       # in-memory
  phonics.repository.postgres.ts   # Drizzle + seedPhonics(db)
  phonics.fixtures.ts              # base seed (English a–z), fixed ids
  phonics.validation.ts            # Zod: params, query, bodies
  phonics.types.ts                 # Grapheme, Sound, Phoneme, Word DTOs
  phonics.service.ts               # rules, DTO mapping (graphemes, sounds, phonemes, words)
  phonics.media.ts                 # media types, normalisation, keys, upload/replace/delete of files
  phonics.routes.ts                # three routers
  phonics.seed-ftm.ts              # FTM seeder (repository + object store; no Postgres knowledge)
  __tests__/                       # api, service, repository (contract + mock + db), seed-ftm, fixtures/ftm/
src/features/languages/            # countPhonics port → 409 on delete
src/shared/http/errors.ts          # ValidationError (VALIDATION_ERROR + details)
src/shared/http/error-handler.ts   # envelope carries AppError details
src/shared/storage/gcs-object-store.ts   # createGcsObjectStore(bucket port), openGcsBucket(name)
src/shared/storage/object-store-config.ts # createConfiguredObjectStore(config, seed) for server and scripts
src/config/env.ts                  # OBJECT_STORE_DRIVER, GCS_CMS_BUCKET; loadObjectStoreConfig
src/shared/db/cli.ts               # command map entries take { db, objects, env }; seed:ftm
scripts/ci/check-deploy-env.sh     # allows OBJECT_STORE_DRIVER, GCS_CMS_BUCKET
test/support/api-steps.ts          # PUT uploads, remembered ids, binary body checks
docs/openapi.yaml                  # every phonics operation
```

**Structure Decision**: single project, feature-driven layout; one new feature folder.

## Design notes

- **Routers**: `/api/graphemes` (graphemes, image, sounds, sound audio), `/api/phonemes`, `/api/words` (words, audio),
  all `signed-in`; writes `requireRole(EDITOR_ROLES)`.
- **DTO assembly**: per request the service loads the language's phonemes (and for words its graphemes and sounds)
  once and maps rows to DTOs; grapheme sounds are sorted with the shared comparator.
- **Language guard**: languages' `remove` first checks content (existing message), then `countPhonics(code) > 0` →
  409 "has graphemes, phonemes or words".
- **Upload limits**: `AppDeps.uploadLimits.media` (default 5 MB) so scenarios can test 413 with small files.
- **Object cleanup**: entity deletes remove rows first, then their objects with `Promise.allSettled` (orphans are
  harmless and never served).
- **CLI**: `COMMANDS` entries become `{ local, run(ctx) }` with `ctx = { db, objects, env }`. Usage text lists
  `migrate|seed|reset|seed:ftm`. `db:reset` also removes the local store's `graphemes/` and `words/` files (never
  GCS), so seeded FTM files are not orphaned.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| New runtime dependency `@google-cloud/storage` (VII) | Deployed environments store CMS files in the GCS bucket `GCS_CMS_BUCKET` with Application Default Credentials (contract, user requirement) | A hand-written JSON-API client would re-implement ADC token exchange, retries and upload semantics; the official client is pure JavaScript (passes the install guard) and is loaded lazily only when `OBJECT_STORE_DRIVER=gcs` |
| Repository returns outcome strings (`'taken'`, `'missing'`, `'in-use'`) instead of only `undefined` | Reference rules without foreign keys must be atomic with the write in Postgres (FR-009) | Check-then-write in the service alone races (dangling segments) |
