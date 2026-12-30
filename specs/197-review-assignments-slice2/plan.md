# Implementation Plan: Review assignments, slice 2

**Branch**: `62-review-assignments-slice2` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md) | **Issue**: #62

## Summary

Four changes inside `src/features/review-assignments`, none to its tables: `update` refuses to cancel a done assignment,
the selection takes `changed`, the single item says what changed since its review, and an answer that repeats one stored
meanwhile is undone.

## Technical Context

TypeScript 5 strict, Node 22, Express 5, Zod 4, Drizzle; nothing added. No migration: 0052 is not used.

## Constitution Check

Same as `specs/062-review-assignments/plan.md`: rules in the service, storage in both repositories under one contract, no
new abstraction. Expand-only for clients: one more accepted value, two more response fields, one more reason for a 409.

## Decisions

- **Done is decided under the assignment's row lock**, in the repository's `update` (outcome `done`), as `cancelled` is. An
  answer locks the same row, so the two run one after the other. The count of open checks is read in that transaction.
- **`changed` is passed to the library's list as it is**, so the range counts over what the library page shows.
- **The marks come from the services the item already reads** (`read.detail(…).review`, `audioVersions.list(…)[].review`);
  no query is added.
- **A repeated answer**: `CheckAnswer.seenAt` is the check's `answeredAt` as the service read it. Under the lock, an equal
  answer (verdict, comment, recording, person) with another `answeredAt` is `repeated`: nothing is stored, the unit is
  undone, and the service starts over with what is stored now. Then either the state stands and nothing is written, or it
  does not and the answer is stored, which is today's rule. Alternative: a unique index on the history; it would refuse
  what #40 allows, the same verdict again on other content.
