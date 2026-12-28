# Implementation Plan: Audit log screen for admins (API part)

**Branch**: `171-audit-log-screen` | **Date**: 2026-12-28 | **Spec**: [spec.md](spec.md) | **Issue**: #171

## Summary

Two filters on `GET /api/audit-log`, `actor` and `recordType`, and `recordType` on each entry, worked out from the
stored kind and operation, so no schema change. The error line for a lost entry exists; it gains a check of the real
line for a change and its place in the deployment document.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. No new dependency, no
migration.

## Constitution Check

- I: everything is inside `src/features/audit-log`. Pass.
- II: `AuditRecordType` is inferred from one constant table. Pass.
- III: scenarios first, each rule once: the filters in the repository contract (mock and Postgres), the coverage of
  kinds in `audit-log.coverage`, and over HTTP only the wiring and the 400s. Pass.
- IV: the query is parsed by the existing Zod schema. Pass.
- V: no table changes; `split_part` and `starts_with` go through Drizzle's `sql` template. Pass.
- VII: one table of kinds, read by the mock, Postgres and the answer. Pass.

## Design

### Kinds of record (`audit-log.record-types.ts`)

`RECORD_TYPES`: per kind, the action kinds, the REST mounts (the segment after `/api/`) and the MCP tool name prefixes.

| Kind | Action kinds | Mounts | Tools |
|---|---|---|---|
| `language` | | `languages` | `languages_`, `language_apps_` |
| `library` | | `phonemes`, `graphemes`, `syllables`, `words`, `sentences`, `library`, `ui-texts` | `library_` |
| `app` | | `apps` | `apps_`, `app_contents_` |
| `engine` | | `engines`, `engine-slugs`, `core-slugs` | `engines_`, `engine_slugs_`, `core_slugs_` |
| `content-item` | | `content-items` | `content_items_` |
| `manifest` | `promote`, `demote` | `game-manifests`, `manifests` | |
| `requirements` | | `requirements` | `requirements_` |
| `publish` | `publish`, `rollback` | `publishing` | |
| `user` | | `users` | |
| `token` | | `mcp-tokens` | |

`recordTypeOf({ kind, operation })`: the kind's own, else the mount in the operation (`PATCH /api/words/{id}`: the
third part between slashes), else the tool's prefix, else null. A tool's name has no slash and a REST operation starts
with its method, so the two never meet.

### Repository

`AuditEntryFilter` gains `actor` and `recordType`. Mock: `matches` compares `actorUserId` and `recordTypeOf(entry)`.
Postgres: `actor_user_id = $1`, and for a kind `kind in (…) or split_part(operation, '/', 3) in (…) or
starts_with(operation, …)`, each part only when the kind has it.

### Route and contract

`auditLogQuerySchema` gains both; `toEntry` adds `recordType`. `docs/openapi.yaml`: the two parameters and the field.

### Error line

No code change. One API scenario: a change while the store refuses every write leaves one JSON line. `docs/deploy.md`:
"Alerts".

## Project Structure

```text
src/features/audit-log/audit-log.record-types.ts (new)
src/features/audit-log/audit-log.{repository,repository.postgres,service,types,validation}.ts, index.ts
src/features/audit-log/__tests__/audit-log.{repository,coverage,service,api,changes.api}.*
docs/openapi.yaml, docs/deploy.md, docs/specs/{PRD,DEVSPEC,TESTSPEC}.md, docs/specs/changes/171-*.md
```

## Complexity Tracking

None.
