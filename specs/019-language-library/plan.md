# Implementation Plan: Per-language asset repository (language library)

**Branch**: `019-language-library` | **Date**: 2026-11-06 | **Spec**: [spec.md](spec.md)

**Input**: [spec.md](spec.md) (CLT-121), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-library-contract.md](contracts/language-library-contract.md); builds on `specs/009-phonics`,
`specs/011-public-phonics-audio`, `specs/017-schema-builder` (references).

## Summary

A new feature module `src/features/library/` adds syllables, sentences, a registry of every library asset (shared
id with the asset's own row, stable human key), a unified read API (counts, filtered and paged lists, detail with
"used by"), and immutable repository snapshots. Phonics keeps words, graphemes and phonemes and gains `gloss`/`tags`, stored audio/image fingerprints and a read-only `phonicsLibrarySource`. **Every asset write and its registry row commit in one transaction** (no backfill, no reconcile): phonics repositories call a transaction-scoped registry writer port (shared interface, library implementation, wired in `repositories.ts`), and the mocks are equally all-or-nothing. Delete guards are atomic through tx-scoped apps/phonics ports. Snapshots are one transaction over the registry's stored fingerprints (audio fingerprints come from object-store checksum metadata). Apps' `references` port gains `targetApps()`, `appExists()` and a tx-scoped `countIn`. Mock and Postgres repositories pass one contract; six expand-only migrations (0015-0020) each ship with a down.

## Technical Context

**Language/Version**: TypeScript on Node.js >= 22 (ES modules); **Dependencies**: Express 5, Zod 4, Drizzle on `pg`;
`node:crypto` for SHA-256 fingerprints; **no new dependency**.

**Storage**: PostgreSQL 16 (`DATA_SOURCE=postgres`) or in-memory mocks; audio in the object store.

**Testing**: Jest + jest-cucumber + supertest; `npm test` (mocks), `npm run test:db` (Postgres, migration round-trip),
`npm run test:coverage` >= 80%.

**Project Type**: REST API service. **Scale**: one language library of up to a few thousand assets.

**Constraints**: phonics routes backward compatible; expand/contract migrations; no cross-feature internal imports.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Feature-driven | New `src/features/library/` with the layout of CLAUDE.md "Adding a feature"; no import of another feature's internals: phonics, apps and languages are reached through their `index.ts` exports and ports wired in `app.ts` | PASS |
| II. Strict types | Row types from the tables (`$inferSelect`), `LibraryAssetRecord` etc. in `library.repository.ts`; request types from Zod; discriminated unions for detail; no `any` | PASS |
| III. BDD test-first | Per task: `*.api.feature`, `*.service.feature`, `*.repository.feature` (+ mock/db steps), Red first; rollback-on-failure scenarios prove atomicity on both implementations | PASS |
| IV. Validated boundaries | Params, query (`limit`, `offset`, enums, UUID), bodies, multipart parsed with Zod/`parseMultipart`; errors are `AppError`s | PASS |
| V. Typed persistence | Drizzle tables in `library.schema.ts`; migrations generated, committed, with downs and guards; expand-only; no FKs; raw SQL only as Drizzle `sql` (backfill is migration SQL) | PASS |
| VI. Green build | typecheck, lint, test:coverage, test:db, build at each task commit | PASS |
| VII. Simplicity | No new dependency; in-memory filtering at library scale; no SQL view; no scheduler | PASS |
| VIII. Atomic commits | 16 tasks, one commit each, each green on its own (phases ordered so no task needs a later one) | PASS |

### Complexity Tracking

| Item | Why | Simpler alternative rejected |
|---|---|---|
| In-memory filter/sort/page per request (R4) | identical behaviour on mock and Postgres; bounded size | SQL pagination: two implementations of the same filter logic |
| Registry writer port and `MockUnit` (R3) | one transaction across features without importing internals; mocks equally atomic | a cross-repository transaction (no mock equivalent) or eventual consistency (rejected by review) |
| Fingerprint columns on phonics tables and checksum from the object store (R8) | snapshots read stored metadata, never files | hashing files at snapshot time |
| Tx-scoped reference guard ports between apps and phonics (R6a) | atomic delete-vs-reference | check-then-act in the service (rejected by review) |
| Moving media-type helpers to `src/shared/http/` (R11) | the library needs them; features cannot import phonics internals | duplicating the extension table |

## Project Structure

```text
specs/019-language-library/        spec.md plan.md research.md data-model.md quickstart.md tasks.md
  contracts/language-library-contract.md, checklists/requirements.md

src/shared/data/asset-registry.ts  (new) AssetType, RegistryEntry, AssetRegistryWriter<Tx>, MockUnit + atomic() helper
src/shared/data/fingerprint.ts     (new) canonicalJson, sha256, content/audio/image fingerprint formulas (pure)
src/shared/storage/*               ObjectStore putFile/putBytes return { size, checksum } (memory, local, GCS drivers)
src/shared/http/media-types.ts     (new, T009) mediaType, extensions, DEFAULT_MEDIA_LIMIT, withFile/sendFile helpers

src/features/library/              (new)
  index.ts                         libraryModule(deps): { library, syllables, sentences, countForLanguage }; exports
                                   tables, registry writers (postgres + mock), mock repo factory, seed, types,
                                   LIBRARY_OBJECT_PREFIXES
  library.keys.ts                  slug + key generation, pure
  library.repository.ts            LibraryRepository port + records + outcomes (registry, syllables, sentences, snapshots)
  library.repository.mock.ts / .fixtures.ts / .repository.postgres.ts / library.schema.ts / library.registry.ts
  library.source.ts                SourceAsset port types and the merge of phonics + own assets
  library.service.ts               syllable and sentence rules
  library.read.service.ts          summary, list (filters, paging), detail, usedBy grouping, pronunciation passthrough
  library.snapshots.service.ts     create (one transaction, dedupe, ids), get, latest, list
  library.media.ts                 syllable/sentence audio put/get/delete
  library.routes.ts, library.validation.ts, library.types.ts
  __tests__/                       library.api.feature, library.read.api.feature, library.snapshots.api.feature,
                                   library.syllables.api.feature, library.sentences.api.feature, library.service.feature,
                                   library.repository.feature + contract/steps/db.steps, library.keys.feature

src/features/phonics/              (changed)  schema (words.gloss/tags, audio/image fingerprint columns), repositories
                                   (registry writer calls inside every write transaction, atomic delete guard
                                   outcome `referenced`), fixtures, types, validation, service (gloss/tags; no
                                   check-then-act), media (stores fingerprints), phonics.library-source.ts,
                                   `lockReferenceTargets` export, index exports
src/features/apps/                 (changed)  references.targetApps / appExists / tx-scoped countIn; the repository that
                                   stores references calls lockReferenceTargets in its transaction
src/features/languages/            language delete transaction also deletes the language's registry rows (factory option)
src/shared/data/repositories.ts    register `library`; builds the registry writer and passes it, `countIn` and
                                   `lockReferenceTargets` as factory options; shared keyed lock for mocks; language guard count
src/shared/db/schema.ts, seed.ts, cli.ts   library tables, seedPhonics/seedLibrary(db, registry), LIBRARY_OBJECT_PREFIXES
src/app.ts                         libraryModule; ports phonicsLibrarySource, apps.references, languageExists; mounts
                                   /api/library, /api/syllables, /api/sentences
drizzle/0015..0020 + drizzle/down/*, drizzle/meta/_journal.json (generated)
docs/openapi.yaml                  every operation; tag `library`; Word gains gloss/tags
env.README.md                      reset and re-seed note; new endpoints
```

## Wiring (ports)

- `repositories.ts` builds one registry writer (Postgres: Drizzle-transaction-scoped; mock: shared in-memory registry with
  `MockUnit` undo) and passes it to the phonics and library repositories as a factory option; phonics sees only the
  `AssetRegistryWriter` interface from `src/shared/data/asset-registry.ts`.
- Tx-scoped guard ports (same factory-option pattern the languages repository already uses): apps `countIn(tx, targets)`
  into phonics; phonics `lockReferenceTargets(tx, refs)` into apps.
- `libraryModule({ repository, objects, languageExists, phonicsSource, references: { usages, targetApps, appExists, count },
  now, generateId, mediaLimits })` is built after phonics and apps (lazy closures where they are mutually needed, as
  phonics/apps already do).
- Language delete guard: `countPhonics + library.countForLanguage` (graphemes, phonemes, words, syllables, sentences,
  snapshots); the Postgres language transaction also deletes the language's registry rows through the writer.

## Risks

- Cross-feature atomicity relies on the factory-option ports: every repository write path must call the registry
  writer; the rollback-on-failure scenarios and a "no live asset without a registry row" db scenario guard it.
- Content saves now lock referenced phonics rows `FOR SHARE`; lock order is language row, then asset rows by sorted id.
- Rolling deploy: an old image writes no registry rows (accepted, `test` only; reset and re-seed).
- Object-store files cannot join a database transaction: store, link in the transaction, delete the replaced file; a
  failure leaves an unreferenced orphan object.
- Breaking exact-shape phonics scenarios: updated in T002 with `gloss: null`, `tags: []`.
- The CLT-122 dependency: none in code, see spec Assumptions.
