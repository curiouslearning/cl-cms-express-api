---
description: "Tasks for spec 114, new reference kinds: syllables and sentences (API)"
---

# Tasks: New reference kinds: syllables and sentences (API)

**Issue**: [#114](https://github.com/curiouslearning/cl-cms-express-api/issues/114)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/reference-kinds.md](contracts/reference-kinds.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `114-reference-kinds` from `origin/develop` (`0a5a16f`), worktree
`wt/api-114-reference-kinds`.

**Tests**: MANDATORY (constitution Principle III). Each task writes its scenarios first and sees them fail (red).

## Commits (constitution Principle VIII)

- One task = one commit: its code, its tests and its `[X]` here.
- Subject `<type>(114-reference-kinds): <TaskID> <summary>`; body `Spec: specs/114-reference-kinds/tasks.md#<TaskID>`,
  `Refs #114` and `Gates (fast mode): <what was run>`.
- Fast mode (the user asked for it): before each commit `npm run typecheck`, `npm run lint` and the tests of the files
  the commit touches (Jest at two workers); a documents-only commit runs lint and `env-docs`,
  `developer-spec.service`, `architecture`. The full gates (typecheck, lint, `test:coverage`, build, `test:db`) run
  once at the end of the branch, in containers.

---

## Phase 1: Spec

- [X] T000 Spec artifacts in `specs/114-reference-kinds/`, one `docs(114-reference-kinds)` commit.

## Phase 2: Foundation (blocks the kinds)

- [X] T001 [US3] Public audio for syllables and sentences. Write
  `src/features/library/__tests__/library.public-audio.api.feature` (+ steps): anyone fetches a syllable's and a
  sentence's recording without credentials from any origin (bytes, type, `Access-Control-Allow-Origin: *`, no
  credentials header, `Cache-Control: no-cache`, strong ETag); a matching `If-None-Match` is 304; no recording or an
  unknown id 404 (still with the CORS and cache headers); a non-UUID id 400. See them fail. Then move
  `sendPublicFile` from `phonics.routes.ts` to `src/shared/http/media-types.ts` (phonics imports it),
  add `createPublicTextAssetAudioRouter` in `library.textassets.routes.ts`, the module's `publicSyllableAudio` and
  `publicSentenceAudio`, `PUBLIC_SYLLABLE_AUDIO_PATH` and `PUBLIC_SENTENCE_AUDIO_PATH`, the two mounts in `src/app.ts`
  and the two operations in `docs/openapi.yaml` (the contract test).
- [X] T002 [US1] Reserved public definitions `cms-syllable` and `cms-sentence` (contract §2.1, §2.2). Update the
  fixture `cms-public-defs.json` first and see the byte-for-byte scenario fail; then add them to `CmsPublicDefName`,
  `CMS_PUBLIC_DEFS` and `CMS_DEF_ORDER` in `apps.compile.ts`.
- [X] T003 [US2] The library's projector and locks. Write `library.projection.service.feature` (+ steps) on mock
  repositories: a syllable and a sentence project to `{ type, id, text, audioUrl }` (audio URL with the base, null
  without a recording, origin-relative with an empty base); an unknown id is `not-found`; a row of another language is
  `wrong-language`; the mock locker returns the keys of the rows that exist and ignores other kinds. See them fail.
  Then `library.projection.ts` (`projectLibraryReferences`, `mockLibraryReferenceLocker`), the Postgres
  `lockLibraryReferenceTargets` (`FOR SHARE`, id order) in `library.textassets.postgres.ts`, exports and the module's
  `projectReferences`.

## Phase 3: The kinds (US1, US2, US4)

- [X] T004 [US1][US2][US4] Add `syllable` and `sentence` to `REFERENCE_KINDS`. Scenarios first: in
  `apps.definition.service.feature` a reference to `syllable` and `sentence` is valid and `ui_text` is refused naming
  the five kinds; in `apps.compile.service.feature` the public schema of such a reference is the `anyOf` of the two
  reserved definitions and `$defs` holds just them; a new `src/features/apps/__tests__/apps.reference-kinds.api.feature`
  (+ steps): a document referencing a syllable and a sentence saves, is served resolved and valid against the public
  schema, and its `audioUrl` plays without credentials; `REFERENCE_NOT_FOUND` and `REFERENCE_WRONG_LANGUAGE`; a text
  change flags the reference `changed` and a re-resolve serves the new text; usages of each kind list the document
  with its path, the library detail's `usedBy` names the app; a delete of a referenced syllable or sentence is 409
  `REFERENCED` `{ contentCount: 1 }` and the row stays; after the document is deleted the delete is 204. See them fail.
  Then `REFERENCE_KINDS`; `apps.references.ts` reads it; the staleness filter in `apps.service.ts` keeps every kind;
  the reference type unions in `apps.types.ts` and `phonics.types.ts`; the outdated reference enum in
  `apps.tool-schemas.ts`; the composed projector in `src/app.ts` (`buildCms` and `startCms`); the lock split in
  `src/shared/data/repositories.ts`; the three `type` enums in `docs/openapi.yaml`.

## Phase 4: Asset sets and MCP (US5)

- [X] T005 [US5] Referenced syllables and sentences join the language asset set. Scenario first in
  `language-assets.api.feature`: a live document referencing a sentence puts its key, with type `sentence`, in
  `GET /api/languages/:code/assets`; see it fail. Then `REFERENCED_TYPES` in `language-assets.service.ts` and
  `docs/language-asset-sets.md`.
- [X] T006 [US5] MCP: the apps tools' descriptions that name the reference kinds name the five. Scenario first in
  `apps.mcp.feature` (`app_contents_resolve`'s description names letters, sounds, syllables, words and sentences); see
  it fail. Then the description, and `docs/mcp-tools.md` (`app_contents_resolve`, `library_get_asset_usages`). The
  outdated-reference output enum already lists the five kinds (T004).
- [X] T007 Game developer spec (`docs/game-developer-spec/game-developer-spec.md`): 8.4 and 8.5 name syllable and
  sentence references and their public audio routes; version 2.2, changelog line. Documents only.

## Phase 5: Living documents (one commit each)

- [X] T008 `docs/specs/PRD.md`: R-11, R-24, R-28 (and R-23's note); v0.21 (v0.20 is claimed by #121), date, trace
  targets, one change-log line.
- [X] T009 `docs/specs/DEVSPEC.md`: sections 6 (the public mounts, any-origin paths, audio served at once), 14 (public
  audio routes, projection, lock), 19 (kinds, reserved definitions, the composed port), 22 (asset set) and 32 (public
  routes games use); v0.29 (v0.28 claimed by #121), date, one change-log line.
- [X] T010 `docs/specs/TESTSPEC.md`: new feature files and changed counts (sections 1, 13, 18, 20, 27, 42), the
  requirement rows; v0.31 (v0.30 claimed by #121), date, one change-log line. UISPEC unchanged (no screen in this repo).

## Review fixes (independent review of #134)

- [X] T011 IMPORTANT: the reference-guard repository contract covers the two new kinds (constitution III). In
  `reference-guard.repository.feature`, a referenced syllable and sentence are refused (outline rows), a save that
  references a deleted word, syllable or sentence is refused, and the delete-racing-a-save scenario runs for each of
  the three ("exactly one wins, 25 times"); `reference-guard.contract.ts` takes the five kinds and creates the
  syllable and sentence through `repos.library`. The mock and the Postgres bindings both run them. Shown able to fail
  by breaking `lockLibraryReferenceTargets` in the working tree (never committed).
- [X] T012 NIT: the composed reference projector in `src/app.ts` checks `isReferenceKind` before splitting, so an
  unknown kind is a clear error naming it, not a phonics lookup. Scenario first in a new
  `apps.reference-port.service.feature` (+ steps): grapheme, word and sound go to phonics, syllable and sentence to
  the library, and an unknown kind is refused with neither owner asked. See it fail.
- [X] T013 NIT: the reference type unions in `apps.types.ts` (`OutdatedReference`, `BlockingContent`) and
  `phonics.types.ts` (`Usage`) use `ReferenceKind` instead of spelling the five kinds: the apps feature's own
  `apps.definition.ts`, and phonics a type-only import from the apps feature's `index.ts` (the architecture test
  allows a feature's public API). Typecheck only; no behaviour changes.
- [X] T014 NIT: `cms-public-defs.json` holds six definitions where ftm-cms's `CMS_DEFS` has four: a note in the two
  feature files that read it (`apps.compile.service.feature`, `apps.ftm-public-schema.service.feature`) says the first
  four match ftm-cms and the last two are this API's; the same line goes into DEVSPEC section 19 with T015.
  Feature-file text only.
- [X] T015 `docs/specs/DEVSPEC.md`: sections 14 and 19 for T011 to T014 (the contract's kinds, the projector's
  unknown-kind error, the fixture note); stays v0.29, one change-log line.
- [X] T016 `docs/specs/TESTSPEC.md`: the new feature file and the recounted ones, section 42's gates; stays v0.31, one
  change-log line.
- [X] T017 `docs/specs/TESTSPEC.md`: section 42's full gates of the merge of `develop` (`2517861`, #121 part 1) on
  `692e2af`; stays v0.31, one change-log line.
- [X] T018 `docs/specs/TESTSPEC.md`: section 42's full gates of the merge of `develop` (`a779eb5`, #131, pull request
  #135), which moved this branch's documents to DEVSPEC v0.33 and TESTSPEC v0.35; one change-log line.

## Dependencies and parallel work

No task runs in parallel (one agent, shared files). T001 → T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009 →
T010. T004 needs T002 (definitions) and T003 (projector, locks); T005 and T006 need T004.

## Implementation strategy

MVP: T001 to T004 (a game can reference, play and keep syllables and sentences). Then asset sets, MCP and documents.
