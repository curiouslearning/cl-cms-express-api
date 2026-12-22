# Implementation Plan: Create a language version from the library (API)

**Branch**: `055-language-version-from-library` | **Date**: 2026-12-22 | **Spec**: [spec.md](spec.md) | **Issue**: #55

## Summary

A new editor route and MCP tool copy a source gameplay document's live version, fill each library reference with the
target language's item of the same library key (or the caller's choice), and either list what is missing (nothing
stored) or store the filled document as a pending draft of the target language's document (#120's drafts and proposed
documents). The match is a port of the apps service, implemented by the library feature over its registry, with a
phonics port for sounds. No migration, no new dependency, no external service.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. Storage: #120's
`app_content_drafts`, unchanged (its text `source` column takes `generated`). No new dependency.

## Constitution Check

- I (feature-driven): the rules live in `src/features/apps` (service, route, tool) and `src/features/library` (the
  match over the registry); neither imports the other: the match is a port (`matchReferences`) wired in `src/app.ts`,
  with a phonics port for sounds (`findSound`, `listSounds`). Pass.
- II: strict types, discriminated results (`{ id } | { missing, label }`). Pass.
- III (tests first, each rule once at the lowest layer): the match rules in `library.match.service.feature` (mock
  library repository, fake sounds); the generation rules in `apps.language-version.service.feature` (mock apps
  repository, fake match and projection ports); the wiring (route, roles, status codes, the real ports end to end
  with the seed) in `apps.language-version.api.feature`; the tool in one MCP scenario. Pass.
- IV: Zod for the body (`.strict()`), errors as `AppError` subclasses (`ValidationError` 400,
  `CodedConflictError('CONTENT_VERSION_MISSING')` 409, the save's 422 `CONTENT_INVALID`); no new error code. Pass.
- V: no schema change, no migration. Pass.
- VI: fast mode per commit; no `drizzle/` or `*.schema.ts` change, so no `test:db` at the end. Pass.
- VII: one service method, one port, one library function; no new abstraction beyond the port the feature rule
  requires. Pass.
- VIII: one commit per task below. Pass.

## Design

### Match (`src/features/library/library.match.ts`)

`matchReferencesByKey({ repository, sounds })(from, to, refs)` → `Map<"type:id", { id } | { missing: true, label }>`:

- Reads both languages' live registry rows once (`listAssets`), by id and by key.
- `grapheme`, `word`, `syllable`, `sentence`: the source row (same type, language `from`); its slug is its key without
  `<from>.<type>.`; the target is the live row with key `<to>.<type>.<slug>`. No source row: missing, label null; no
  target: missing, label = the source row's text.
- `sound`: `sounds.find(id)` gives its letter and phoneme; both are matched as above; the target sound is the target
  letter's sound with the target phoneme (`sounds.ofGraphemes([letter])`). Missing label `"<letter> /<phoneme>/"`.

The library module exposes it as `matchReferences(from, to, refs)`, given a `sounds` port in its deps; `src/app.ts`
passes phonics' repository reads.

### Service (`apps.service.ts`)

`createLanguageVersion(appId, contentId, input, by, base)`:

1. The source must be a document of the app (a proposed document is 404, as a read); the target language exists (400)
   and differs from the source's (400); the schema version is the revision asked for, else the active one; the source
   needs a live version for it (409 `CONTENT_VERSION_MISSING`; a legacy app has none).
2. `collectReferences(definition, data)`; choices first (each `type:sourceId` → `targetId`), then `matchReferences`
   for the rest; replacements built with `replaceAt` (each reference becomes `{ type, id: target }`).
3. The result: counts, missing (path, type, sourceId, label), `missingByType` over `REFERENCE_KINDS`, `ready`.
4. Not ready, or a dry run that is ready after the check below: 200 with `content: null`.
5. Ready: `validateAgainst(target, filled)`, `resolve(target, filled, langCode)` (422 as a save); dry run stops here.
   The target document: the content of the app with that name in that language → its draft (`insertDraft`,
   `basedOnVersionId` = its live version for the schema version or null); else the proposed document with that name
   in that language (`listProposals`) → its id; else a new id with `name` and `langCode`. Source `generated`,
   `createdBy` the caller. 201 with the content view (the draft shown).

### Route and tool

- `POST /api/apps/:id/contents/:contentId/language-version`, `editorOnly`, signed-in (session or bearer), body
  `createLanguageVersionSchema`: `langCode` (language code rules of a create), `name?` (content name rules),
  `schemaRevision?`, `dryRun?` (default false), `choices?` (up to 1000 `{ type, sourceId, targetId }`, uuids). 201 +
  `Location` of the target content when stored, else 200.
- MCP `app_contents_create_language_version` (edit), same inputs plus `appId`, `contentId`; the answer with the
  content summarised as the other write tools do.
- `docs/openapi.yaml` (operation `createLanguageVersion`, `x-roles` editor, 400 on the path parameters, the result
  schema, `generated` in the version `source` enum), `docs/mcp-tools.md`.

## Project Structure

```
src/features/library/library.match.ts            (new)
src/features/library/index.ts                    (module: matchReferences, deps: sounds)
src/features/library/__tests__/library.match.service.feature/.steps.ts (new)
src/features/apps/apps.service.ts, apps.types.ts, apps.validation.ts, apps.routes.ts, index.ts
src/features/apps/mcp/apps.tools.ts, apps.tool-schemas.ts
src/features/apps/__tests__/apps.language-version.service.feature/.steps.ts (new)
src/features/apps/__tests__/apps.language-version.api.feature/.steps.ts (new)
src/app.ts                                       (wiring the two ports)
docs/openapi.yaml, docs/mcp-tools.md, docs/specs/*.md, docs/specs/changes/55-*.md
```

## Complexity Tracking

None.
