# Implementation Plan: New reference kinds (syllables and sentences)

**Branch**: `114-reference-kinds` | **Date**: 2026-12-17 | **Spec**: [spec.md](spec.md) | **Issue**: #114

## Summary

Add `syllable` and `sentence` to the reference kinds of `cms-definition/1`. The apps feature compiles them (authoring
enum, two new reserved public definitions) and resolves them through its `projectReferences` port, which `src/app.ts`
now composes from two owners: phonics (grapheme, word, sound) and the library (syllable, sentence). The library
exports a projector (`{ type, id, text, audioUrl }`), a Postgres `FOR SHARE` lock of referenced syllable and sentence
rows and its mock counterpart; `src/shared/data/repositories.ts` hands the apps repository a lock that splits targets
between phonics and the library. The library mounts two public audio routers (`/api/public/syllables`,
`/api/public/sentences`), served like the word's. Usages and the `REFERENCED` delete guard already work by kind; they
become reachable and are tested. The language asset set counts referenced syllables and sentences. MCP schemas and
descriptions, OpenAPI and the documents follow.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node.js 22, Express 5, Zod 4, Drizzle on Postgres 16
**Primary Dependencies**: none new
**Storage**: none new; no migration (`app_content_references.ref_type` is free text)
**Testing**: jest-cucumber: API scenarios through the whole app (mock in `npm test`, Postgres in `npm run test:db`),
compile and definition service scenarios, the OpenAPI contract test
**Target Platform**: the API image, unchanged
**Project Type**: web service
**Performance Goals**: one extra read per save when a document references syllables or sentences (rows by id)
**Constraints**: existing compiled schemas and the four reserved definitions stay byte for byte; existing routes unchanged
**Scale/Scope**: 2 kinds, 2 public routes, 2 reserved definitions

## Constitution Check

- I. Feature-driven: the library owns its projector, lock and public routers; the apps feature sees only its port;
  `src/app.ts` and `repositories.ts` only compose (split by kind). Pass.
- II. Types: `ReferenceKind` widens from `REFERENCE_KINDS`; public types list the five kinds; no `any`. Pass.
- III. Tests first: each task's scenarios written and seen red before its code; Postgres paths run in `test:db`. Pass.
- IV. Validated boundaries: public params parsed with `z.uuid()`; errors are `AppError`s. Pass.
- V. Persistence: no schema change; the lock uses Drizzle `for('share')` in id order. Pass.
- VI/VIII. One commit per task; fast mode per commit (the user asked); full gates once at the end in containers. Pass.
- VII. Simplicity: no new dependency; `sendPublicFile` moves to `src/shared/http/media-types.ts` so phonics and the
  library share it instead of a copy. Pass.

Post-design re-check: unchanged. Pass.

## Project Structure

### Documentation (this feature)

```text
specs/114-reference-kinds/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/reference-kinds.md
└── checklists/requirements.md
```

### Source Code

```text
src/features/apps/apps.definition.ts        # REFERENCE_KINDS + syllable, sentence
src/features/apps/apps.compile.ts           # CmsPublicDefName, CMS_PUBLIC_DEFS, CMS_DEF_ORDER + cms-syllable, cms-sentence
src/features/apps/apps.references.ts        # KINDS → REFERENCE_KINDS
src/features/apps/apps.service.ts           # staleness keeps every kind
src/features/apps/apps.types.ts             # reference type unions
src/features/apps/mcp/apps.tool-schemas.ts  # outdated reference enum; descriptions
src/features/library/library.projection.ts  # projectLibraryReferences, lock (mock), PUBLIC_*_AUDIO_PATH
src/features/library/library.textassets.postgres.ts # lockLibraryReferenceTargets (FOR SHARE)
src/features/library/library.textassets.routes.ts   # createPublicTextAssetAudioRouter
src/features/library/index.ts               # exports; module's publicSyllableAudio, publicSentenceAudio, projectReferences
src/features/phonics/phonics.types.ts       # Usage reference type union
src/features/language-assets/language-assets.service.ts # REFERENCED_TYPES + syllable, sentence
src/shared/http/media-types.ts              # sendPublicFile (moved from phonics.routes.ts)
src/shared/data/repositories.ts             # lock split by kind
src/app.ts                                  # composed projector (buildCms and startCms); two public mounts
docs/openapi.yaml, docs/mcp-tools.md, docs/language-asset-sets.md, docs/game-developer-spec/game-developer-spec.md
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md  # last tasks
```

**Structure Decision**: the projection lives in the library next to its rows, as phonics' does; the composition by
kind stays in the composition roots.

## Complexity Tracking

None.
