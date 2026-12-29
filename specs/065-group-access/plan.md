# Implementation Plan: Group access and targeting

**Branch**: `65-group-access` | **Date**: 2026-12-28 | **Spec**: [spec.md](spec.md) | **Issue**: #65

**Now**: slice 1 (parts 1a and 1b) is built, on george's decision of 29 Dec 2026. Slice 2 waits.

## Summary

A new feature `groups` stores groups and the manifest each gets per language (slice 1: API, then one web screen).
Publish then writes one public file per group and per group manifest (slice 2). Phones hold the group code; the CMS
stores no members.

| Part | Repo | Safe to release alone | Waits for |
|---|---|---|---|
| 1a. Groups API | API | Yes: nothing published changes | Nothing |
| 1b. Groups screen | Web | Yes, after 1a is released; says groups do not reach phones yet | 1a |
| 2a. Read group files (rollback check, pack protection) | API | Yes: nothing writes them yet | Stephanie and Creesen's confirmation; the parent app team's agreement on the contract |
| 2b. Publish and preview write and show them; contract 1.4 | API | Only after 2a is released, so putting the previous image back still works | 2a |
| 2c. The preview's group section; the notice removed | Web | Yes, after 2b | 2b |

## Technical Context

**Language/Version**: TypeScript 5 strict, Node 22

**Primary Dependencies**: Express 5, Zod 4, Drizzle on `pg`; none new

**Storage**: PostgreSQL 16, two new tables; slice 2 adds files to the content bucket

**Testing**: Jest and jest-cucumber, each rule once at the lowest layer (TESTSPEC 2.1); `npm run test:db`

**Target Platform**: the CMS API and web app; slice 2's readers are the parent app's builds

**Project Type**: web service, with a screen in `cl-cms-react-app`

**Constraints**: no learner data (R-43); live files unchanged; expand-only migration; `schemaVersion` stays 2

**Scale/Scope**: tens of groups, a few languages each

## Constitution Check (constitution 1.10.0)

- **I. Feature-driven**: pass. New folder `src/features/groups`; manifests and languages reached through ports wired
  in `src/app.ts` and `src/shared/data/repositories.ts`.
- **II. Types**: pass. Records inferred from the tables, input from Zod.
- **III. Tests first**: pass. Service, repository contract and API scenarios before code.
- **IV. Boundaries**: pass. Zod on every input; `AppError` codes in [contracts/rest-api.md](contracts/rest-api.md).
- **V. Persistence**: pass. Mock and Postgres behind one interface; one generated migration with its down.
- **VI, VIII. Green, atomic commits**: pass. Sized at `/speckit-tasks`.
- **VII. Simplicity**: pass. No new role, dependency, scheduler or device endpoint; no MCP tool in slice 1.

Checked again after the design: no violation, so no Complexity Tracking.

## Design, slice 1

- **Data**: [data-model.md](data-model.md). **Routes**: [contracts/rest-api.md](contracts/rest-api.md).
- **Rules** in `groups.service.ts`; writes run under a lock on the group, as manifests do.
- **Giving a manifest while someone deletes it**: the write locks the manifest row (`for key share`) in its
  transaction through a port, as `lockPins` does for content items. The manifest delete, which holds its row for
  update, asks a port which groups list it and refuses with 409 `MANIFEST_IN_GROUPS`.
- **Deleting a language**: the languages repository's `deleteDependents` also removes the language's group rows.
- **Audit**: the `change` entry comes from the existing seam. Group and manifest ids are both in the path, and a
  replaced manifest's id is added with `addStoredRecords`; no new audit kind of entry. `RECORD_TYPES` gains the kind of
  record `group` (mount `groups`). A PATCH or PUT that changes nothing calls `markNothingStored`, and both are listed in
  `RECORDED_WHEN_STORED`.
- **Access**: mount `signed-in`, not opened to reviewers (R-59); writes add `requireSession()` and
  `requireRole(EDITOR_ROLES)`.
- **A write touches only the languages it changes**: rows of other languages are never written back, so a language
  deleted at the same time cannot leave a row behind.
- **Content copy**: both tables join `MOVED_TABLES` after `game_manifests` (a test fails until they are listed). A
  copy that leaves a language behind leaves its group rows behind; the group itself moves.

### Web (part 1b, in `cl-cms-react-app`, its own spec section)

- Screen S41: "Groups" in the Release menu, `/groups` and `/groups/:id`, laid out like Manifests: list, then one group.
- A group: name, code with a copy button, status, a row per language with its manifest and state (link to the
  manifest), "Give a manifest", "Take away", "Close group". Read-only for contributors.
- A permanent notice in slice 1: "Groups don't reach phones yet." The name and description fields say not to enter
  people's names.
- The refused manifest delete names the groups.

## Design, slice 2 (outline; planned in full after the contract is agreed)

- Files: [contracts/published-files.md](contracts/published-files.md).
- `v2-format`: paths and JSON Schemas of the two files. `v2-publish`: generates them after the language files, from
  the same builder and rules.
- `revisions`: writes language, manifest, group files, then `index.json`; `manifests` of a revision also holds the
  group manifests, so `onPublished` moves them to Production and the audit entry names them.
- These places know only language files today and must learn the new ones: the pack references (`LANGUAGE_FILE` in
  `revisions.references.ts`; missed, a clean-up could remove a pack a live group uses), the rollback's stored-set
  check, the preview's diff, `summary`, the "language file(s)" error wording.
- Revisions' `manifests` lists one manifest per language today; its readers (`revisions_get_status`, the audit
  entries) are checked for that assumption.
- If S5 is "yes": a manifest an open group lists can be locked, and refuses edits while it is.

## Project Structure

```text
specs/065-group-access/
  spec.md  plan.md  research.md  data-model.md  quickstart.md
  checklists/requirements.md
  contracts/rest-api.md  contracts/published-files.md

src/features/groups/                 new (slice 1)
  index.ts  groups.routes.ts  groups.service.ts  groups.validation.ts  groups.types.ts
  groups.repository.ts  groups.repository.mock.ts  groups.repository.postgres.ts
  groups.schema.ts  __tests__/       (no fixtures: like manifests, the sample data has none)
src/features/game-manifests/         the delete refusal; the row lock port
src/features/audit-log/              the kind of record `group`; the two writes recorded only when stored
src/shared/db/                       schema, copy plan
src/shared/data/repositories.ts      registration, ports, and the language delete's dependents
src/app.ts                           mount and ports
drizzle/, drizzle/down/              one migration
docs/openapi.yaml                    the operations
```

**Structure Decision**: one new API feature folder. Groups are not put inside `game-manifests`: that feature owns what
a manifest holds, and groups own who gets it.

## Risks

| Risk | What we do |
|---|---|
| The screen suggests groups work before phones read them | The notice in 1b; slice 2 and the parent app tracked as separate parts |
| The parent app team wants another shape | Nothing public is written until they agree; slice 1's data fits options A to C of the spec |
| A study's content changes because someone else publishes | S5; the preview lists group changes apart |
| A pack used only by a group is cleaned up | 2a comes before 2b |
| The code is passed around, so a study's groups mix | S2 says so; usage data shows which code each phone carries |
| Names of people typed into a group | The notice on the fields; group files hold neither name nor description |
