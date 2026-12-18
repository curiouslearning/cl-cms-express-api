# Implementation Plan: Audit log for Publish and rollback

**Branch**: `63-publish-audit-log` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

## Summary

A new feature folder, `src/features/audit-log`, holds an append-only log: a table `audit_entries` (migration `0038`
and its down), a repository (mock and Postgres, one contract), a service with the `record` port and the paged read,
and `GET /api/audit-log` (signed in, admins only). The revisions service gets one required dependency, `audit`, and
calls it once per Publish or rollback, after the revision's outcome is recorded. `publish` and `rollback` take the
signed-in person (`{ id, email }`) instead of the email alone, so the line names the user id.

## Technical Context

TypeScript strict, Express 5, Zod 4, Drizzle on Postgres 16, Jest + jest-cucumber + supertest; no new dependency.

## Design

- **Port** (`AuditRecorder`, exported from `@/features/audit-log`): `record(input: AuditEntryInput): Promise<void>`.
  It adds an id (`randomUUID`, injectable), tries `repository.append` up to 3 times (idempotent: `on conflict (id) do
  nothing`; the mock keeps the first), and after the third failure logs `audit entry not recorded` at error level with
  the line's fields and the error's name and message (`errorFields(error, false)`). It never throws.
- **Hook in revisions** (`revisions.service.ts`): `publish(by)` and `rollback(number, by)` run inside `audited(kind,
  by, rollbackOf, go)`. `go` receives a trail that `run` fills (revision number, the files recorded, the manifests).
  On success it records `succeeded`; on any thrown error it records `failed` with `{ code, message }` of an `AppError`
  (else `INTERNAL_ERROR`, "The publish failed unexpectedly") and rethrows. The time is the service's `now()`.
  `Recorded` gains `manifests` so a failure after the files were produced still lists them.
- **Read**: `list({ limit, offset, kind?, from?, to? })` → `{ items, total, limit, offset }`, order `at` desc then
  `seq` desc (mock: insertion counter; Postgres: `bigserial`).
- **Wiring**: `repositories.ts` (`auditLog`), `schema.ts`, `app.ts` mount `{ path: '/api/audit-log', access:
  'signed-in' }` and `audit: auditLog.recorder` in `revisionsServiceDeps`. No seed rows (a fresh environment has no
  line), so `seed.ts` is unchanged.

## Constitution Check

- I Feature-driven: one folder; revisions imports only the type `AuditRecorder` from the feature's `index.ts`; app.ts
  wires the port. ✔
- II Types: `AuditEntryRecord` from `$inferSelect` (minus `seq`); input types from Zod. ✔
- III Tests first: api, service and repository scenarios, red first. ✔
- IV Validated boundaries: query parsed with Zod; errors through `AppError`. ✔
- V Persistence: generated migration `0038_audit-log` with `drizzle/down/0038_audit-log.sql` (guard: table). Expand
  only. ✔
- VI/VIII: one commit per task, fast mode; CI is the full run; `test:db` once locally (migration branch). ✔
- VII: no new dependency; no abstraction beyond the port the brief asks for. ✔

## Complexity Tracking

None.
