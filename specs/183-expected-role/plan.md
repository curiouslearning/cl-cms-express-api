# Implementation Plan: A change to a user says which role the admin saw

**Branch**: `183-expected-role` | **Date**: 2026-12-29 | **Spec**: [spec.md](spec.md) | **Issue**: #183

## Summary

`updateUserSchema` requires `expectedRole`. The service, which treated it as optional, compares it always and always
writes on the role it read. The contract lists the field as required, and every test that sends the request sends it.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. No new dependency, no
migration, no repository change (mock and Postgres already write conditionally on a role).

## Constitution Check

- I, II: one feature; the input type stays inferred from the schema. Pass.
- III: scenarios first. The new rule is request validation, so its scenario is at the API; the service's tests give the
  role the person has, unless a scenario says what the admin saw. Pass.
- IV: Zod refuses the request before the service. Pass.
- V: nothing stored changes. The contract tightens a request, which the released web already satisfies (spec,
  Clarifications). Pass.
- VII: less code in the service, none added. Pass.

No violation, before or after design.

## Design

- `users.validation.ts`: the optional fields stay `.partial()`; `expectedRole` is added beside them, required.
- `users.service.ts`: `assertAsSeen` compares the role always; `onRole` goes, and the write's `role` is always the one read.
- `docs/openapi.yaml`, `updateUser`: `required: [expectedRole]`, and the description says so.

## Validation

`npx jest src/features/users src/features/content-items src/features/audit-log src/shared/http`, then the full gates.

## Project Structure

```text
src/features/users/users.{validation,service}.ts
src/features/{users,audit-log,content-items}/__tests__/*, test/support/api-steps.ts
docs/openapi.yaml, docs/specs/{DEVSPEC,TESTSPEC}.md, docs/specs/changes/183-*.md
```

No `data-model.md`, `contracts/`, `research.md` or `quickstart.md`: no data or set-up changes, the contract is
`docs/openapi.yaml`, and the questions are answered in the spec.

## Complexity Tracking

None.
