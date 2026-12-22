# Implementation Plan: Read the schema from an uploaded game

**Branch**: `119-schema-from-upload` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md) | **Issue**: #119

## Summary

An engine upload reads `content-schema.json` from its ZIP while the upload is still in its temporary file, as the
requirements file is read. The apps feature owns the reading (`apps.package.ts`: one entry through the shared ZIP
reader, 5 MB cap, UTF-8, JSON object, no U+0000), the conversion (the existing `importJsonSchema` and definition
check) and a new one-row-per-app store, `app_schema_proposals` (its own small repository, mock and Postgres). The
content-items upload gains a `readSchema` port and a `schema` notice in its answer; `src/app.ts` wires the port to the
apps module's `openPackage`. Two routes read and dismiss the proposal; deleting an app deletes it. An admin saves it
with the existing versions route.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js 22, Express 5, Zod 4, Drizzle on Postgres 16
**Primary Dependencies**: none new (`yauzl` through `src/shared/zip/zip-reader.ts`)
**Storage**: one new table `app_schema_proposals` (migration `0040_app-schema-proposals` with a guarded down)
**Testing**: jest-cucumber: the reader and the proposals service with fakes and real ZIPs, the repository contract (mock
and Postgres), API scenarios through the whole app, the OpenAPI contract test
**Target Platform**: the API image, unchanged
**Project Type**: web service
**Performance Goals**: an engine upload reads one ZIP central directory more and at most 5 MB of one entry
**Constraints**: no upload writes a schema version; a bad schema file never fails the upload; expand-only migration
**Scale/Scope**: 1 table, 2 routes, 1 port, 1 answer field

## Constitution Check

- I. Feature-driven: apps owns reading, converting and storing proposals; content-items owns the port and the notice
  type; `src/app.ts` wires them; neither imports the other. Pass.
- II. Types: the proposal record is `$inferSelect` of the new table; input is Zod-parsed; the file's JSON is `unknown`
  until checked. Pass.
- III. Tests first: each task's scenarios are written and seen red first; the repository contract runs on both
  implementations. Pass.
- IV. Validated boundaries: the file is untrusted input, parsed strictly; params with `idParamsSchema`; errors are
  `AppError`s. Pass.
- V. Persistence: a generated migration with its down (guard on the table), expand only; Drizzle only. Pass.
- VI/VIII. One commit per task, fast mode per commit; `test:db` once at the end (the branch changes `drizzle/`). Pass.
- VII. Simplicity: no new dependency; one proposal per app, no history, no new version source, no MCP tool. Pass.

Post-design re-check: unchanged. Pass.

## Project Structure

### Documentation (this feature)

```text
specs/119-schema-from-upload/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/schema-proposals.md
└── checklists/requirements.md
```

### Source Code

```text
src/features/apps/apps.package.ts                       # readSchemaFile(zipPath): the strict reader
src/features/apps/apps.schema.ts                        # appSchemaProposalsTable
src/features/apps/apps.proposals.repository.ts          # SchemaProposalsRepository, SchemaProposalRecord
src/features/apps/apps.proposals.repository.mock.ts     # in-memory
src/features/apps/apps.proposals.repository.postgres.ts # Postgres
src/features/apps/apps.proposals.service.ts             # openPackage, get, dismiss
src/features/apps/apps.routes.ts, apps.types.ts, index.ts
src/features/content-items/content-items.uploads.ts     # readSchema port, itemId in PackageUpload, `schema` notice
src/features/content-items/content-items.types.ts, index.ts
src/shared/data/repositories.ts, src/shared/db/schema.ts, src/shared/db/copy/copy-plan.ts, src/app.ts
drizzle/0040_app-schema-proposals.sql, drizzle/down/0040_app-schema-proposals.sql
docs/openapi.yaml, docs/game-developer-spec/game-developer-spec.md
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md (fragments)  # last tasks
```

**Structure Decision**: the proposal is apps data (it belongs to an app and is converted by the apps importer); the
upload only reports what became of it, as with requirements.

## Complexity Tracking

None.
