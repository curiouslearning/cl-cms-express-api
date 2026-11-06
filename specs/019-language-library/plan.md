# Implementation Plan: Per-language asset repository (language library)

**Branch**: `019-language-library` | **Date**: 2026-11-06 | **Spec**: [spec.md](spec.md)

**Input**: [spec.md](spec.md) (CLT-121), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-library-contract.md](contracts/language-library-contract.md); builds on `specs/009-phonics`,
`specs/011-public-phonics-audio`, `specs/017-schema-builder` (references).

## Summary

A new feature module `src/features/library/` adds syllables, sentences, a registry of every library asset (shared
id with the asset's own row, stable human key), a unified read API (counts, filtered and paged lists, detail with
"used by"), and immutable repository snapshots. Phonics keeps words, graphemes and phonemes, gains `gloss`/`tags` on
words, a read-only `phonicsLibrarySource`, an optional `assetEvents` hook and (T013) a `soundInUse` guard dep.
Apps' `references` port gains `targetApps()`. All wiring is in `src/app.ts`; mock and Postgres repositories pass one
contract; six expand-only migrations (0015-0020) each ship with a down.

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
| III. BDD test-first | Per task: `*.api.feature`, `*.service.feature`, `*.repository.feature` (+ mock/db steps), Red first; registry backfill covered by a db scenario | PASS |
| IV. Validated boundaries | Params, query (`limit`, `offset`, enums, UUID), bodies, multipart parsed with Zod/`parseMultipart`; errors are `AppError`s | PASS |
| V. Typed persistence | Drizzle tables in `library.schema.ts`; migrations generated, committed, with downs and guards; expand-only; no FKs; raw SQL only as Drizzle `sql` (backfill is migration SQL) | PASS |
| VI. Green build | typecheck, lint, test:coverage, test:db, build at each task commit | PASS |
| VII. Simplicity | No new dependency; in-memory filtering at library scale; no SQL view; no scheduler | PASS |
| VIII. Atomic commits | 14 tasks, one commit each, each green on its own (phases ordered so no task needs a later one) | PASS |

### Complexity Tracking

| Item | Why | Simpler alternative rejected |
|---|---|---|
| In-memory filter/sort/page per request (R4) | identical behaviour on mock and Postgres; bounded size | SQL pagination: two implementations of the same filter logic |
| Reads that reconcile the registry (R3) | rolling-deploy window and failed hooks must not hide assets | none: eager-only can lose a row |
| Hashing audio at snapshot time (R8) | true content fingerprint | store a hash on every audio write: touches phonics media and leaves old rows empty |
| Moving media-type helpers to `src/shared/http/` (R11) | the library needs them; features cannot import phonics internals | duplicating the extension table |

## Project Structure

```text
specs/019-language-library/        spec.md plan.md research.md data-model.md quickstart.md tasks.md
  contracts/language-library-contract.md, checklists/requirements.md

src/features/library/              (new)
  index.ts                         libraryModule(deps): { library, syllables, sentences, countForLanguage }; exports
                                   tables, mock repo factory, seed, types, LIBRARY_OBJECT_PREFIXES
  library.keys.ts                  slug + key generation (the rule of data-model.md), pure
  library.fingerprint.ts           canonical JSON, SHA-256 helpers, snapshot digest, pure
  library.repository.ts            LibraryRepository port + records + comparators (registry, syllables, segments,
                                   sentences, snapshots), outcome types (taken, missing, in-use, not-found, no-language)
  library.repository.mock.ts / .fixtures.ts / .repository.postgres.ts / library.schema.ts
  library.source.ts                the AssetSource port types (SourceAsset) and the merge of phonics + own assets
  library.service.ts               syllables and sentences rules, reconcile
  library.read.service.ts          summary, list (filters, paging), detail, usedBy grouping
  library.snapshots.service.ts     create (dedupe, fingerprints, ids), get, latest, list
  library.media.ts                 syllable/sentence audio put/get/delete, delete with file removal
  library.routes.ts                createLibraryRouter, createSyllablesRouter, createSentencesRouter
  library.validation.ts, library.types.ts
  __tests__/                       library.api.feature, library.read.api.feature, library.snapshots.api.feature,
                                   library.syllables.api.feature, library.sentences.api.feature,
                                   library.service.feature, library.repository.feature + contract/steps/db.steps,
                                   library.keys.feature, library.registry.backfill.db.steps (db only)

src/features/phonics/              (changed)  schema (words.gloss, tags), repository mock/postgres, fixtures, types,
                                   validation, service (gloss/tags, assetEvents, soundInUse), routes unchanged,
                                   new phonics.library-source.ts + index.ts exports; media imports shared media types
src/features/apps/                 (changed)  references.targetApps in index.ts, repository port + mock + postgres
src/features/languages/            no change (ports only)
src/shared/http/media-types.ts     (new) mediaType, extensions, DEFAULT_MEDIA_LIMIT, withFile helpers moved from phonics.media
src/shared/data/repositories.ts    register `library`; Postgres language delete guard counts library rows
src/shared/db/schema.ts, seed.ts, cli.ts   library tables, seedLibrary, LIBRARY_OBJECT_PREFIXES for db:reset
src/app.ts                         build libraryModule; ports: phonicsLibrarySource, apps.references.targetApps/usages/count,
                                   languageExists; assetEvents for phonics; mounts /api/library, /api/syllables, /api/sentences;
                                   languages countLibrary
drizzle/0015..0020 + drizzle/down/*, drizzle/meta/_journal.json (generated)
docs/openapi.yaml                  every operation; tag `library`; Word schema gains gloss/tags
docs/migrations.md                 one note: registry rollback and benign data loss
env.README.md                      note the new endpoints and prefixes (if it lists them)
```

## Wiring (ports, all in `src/app.ts`)

- `phonicsModule({ ..., assetEvents: { created, deleted }, soundInUse })` where `assetEvents` calls
  `library.registerAsset` / `retireAsset` and `soundInUse` calls the library's `soundUsedBySyllable` (T013).
- `libraryModule({ repository, objects, languageExists, phonicsSource: phonicsLibrarySource(repos.phonics, ...),
  references: { count, usages, targetApps } from apps, soundLookup: phonics.languageSounds (T013), now, generateId,
  mediaLimits, publicApiBase? })`.
- Circularity as with phonics/apps today: the library is built after phonics and apps; phonics' hooks are lazy
  closures (`(e) => library.registerAsset(e)`), only called once all exist.
- Language delete guard: the languages service `countPhonics` becomes `countPhonics + library.countForLanguage`; the
  Postgres tx count adds `countLibraryRows(tx, code)` (syllables + sentences + snapshots; registry rows follow their
  assets and do not count on their own).

## Risks

- Reads that write (reconcile): idempotent and bounded; covered by scenarios for retry on a key unique-violation.
- Snapshot time with large audio sets (tens of MB read): sequential-with-concurrency-8 reads; documented in the contract.
- Rolling deploy: the previous image creates words with no registry row; reconcile on the first library read fixes it.
- Syllable composition guard is check-then-act (R7).
- Breaking exact-shape phonics scenarios: updated in T001 with `gloss: null`, `tags: []`.
- The CLT-122 dependency: none in code, see spec Assumptions.
