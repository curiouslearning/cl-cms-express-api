# Implementation Plan: Audit log of every change through the web app and MCP

**Branch**: `118-audit-log-every-change` | **Date**: 2026-12-22 | **Spec**: [spec.md](spec.md)

## Summary

The audit log (`src/features/audit-log`, #63) gains a fifth kind, `change`, and five columns on `audit_entries`
(`via`, `operation`, `path`, `status`, `records text[]`), in migration `0042_audit-log-changes` with its down. Two
seams record every write once per request:

- **REST**: `recordChanges({ recorder, mountPath })` from the audit-log feature, a handler `createAppWithCms` puts in
  front of each `signed-in` and `session` mount's router (`recordsChanges(access)`). For POST, PUT, PATCH and DELETE it
  wraps `res.end`: when the status is 2xx and the operation (`<METHOD> <mount path><route path>` with `{param}`s) is
  not in `NOT_RECORDED`, it awaits `recorder.recordChange(...)` and then ends the response.
- **MCP**: `createMcpRegistry({ ..., onWrite })`, a port called (awaited) after a successful write tool call with the
  tool's name, the caller's user and the ids it reported. `buildCms` wires it to the audit log's `toolChangeRecorder`,
  which skips the check-only tools (`NOT_RECORDED_TOOLS`) and calls that touched nothing.

`GET /api/audit-log` accepts `kind=change` and `record=<id>`; each entry carries `change` (or null).

## Technical Context

TypeScript strict, Express 5, Zod 4, Drizzle on Postgres 16, Jest + jest-cucumber + supertest; no new dependency.

## Design

- **Types** (`audit-log.types.ts`): `AUDIT_KINDS` adds `change`; `AUDIT_VIA = ['session', 'bearer', 'mcp']`;
  `AuditChange = { via, operation, path, records, status }`; `AuditEntry.change: AuditChange | null`.
- **Schema**: `via text`, `operation text`, `path text`, `status integer` (nullable: null for the older kinds),
  `records text[] not null default '{}'`, a GIN index on `records`; the kind check includes `change`.
- **Migration** `0042_audit-log-changes` (generated). Down: drops the index and the five columns (guards: column on
  each, `records` with its default `'{}'`) and restores the old kind check `NOT VALID`, so `change` rows left by a
  forced down do not stop it and the previous image (which never writes `change`) keeps working. Expand only.
- **Repository**: `findPage` filter `record` (mock: `records.includes`; Postgres: `records @> array[id]`).
- **Service**: `recordChange(input)` builds the row (kind `change`, outcome `succeeded`, empty languages and
  manifests) and stores it with `record`'s tries and error-log fallback.
- **Coverage list** (`audit-log.coverage.ts`): `NOT_RECORDED` (contract operation → reason) and
  `NOT_RECORDED_TOOLS` (tool → reason).
- **Route**: `auditLogQuerySchema.record` (1–200 characters).
- **Wiring** (`src/app.ts`): the audit log module is built before the MCP registry; `recordsChanges(access)` is
  exported for the coverage scenario.

## Constitution Check

- I Feature-driven: the MCP feature gets a port (`onWrite`), never imports audit-log; `app.ts` wires. ✔
- II Types from the schema (`$inferSelect`), Zod for the query. ✔
- III Tests first per task (red then green). ✔
- IV Boundaries validated; errors through `AppError`. ✔
- V Generated migration with its down, expand/contract, `docs/migrations.md` row. ✔
- VI/VIII One commit per task, fast mode, `test:db` once at the end. ✔
- VII No new dependency; the two seams are the smallest change that logs every write. ✔

## Complexity Tracking

None.
