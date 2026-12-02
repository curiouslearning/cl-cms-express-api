# Evidence: the rollback route's session guard is tested (spec 036 AC13, CLT-225's criteria)

Recorded 2026-11-30 while implementing T007, in `node:22-bookworm-slim` on the T007 working tree. Each mutation was
made by hand in `src/features/revisions/revisions.routes.ts`, the two suites below run, and the file restored.

Suites: `src/features/revisions/__tests__/revisions.access.api.steps.ts`, `src/shared/http/__tests__/contract.steps.ts`.

## Mutation 1: `sessionOnly` removed from `POST /:number/rollback`

7 of 35 failed:

- Only a session rolls back (CLT-220 AC13): the upload bearer token, and the session sent with an edit token.
- A bearer token gets the session message on rollback, not the role message: all three rows.
- Each operation's security matches its mount's access level (the documented `cookieAuth` no longer matches).
- Documenting a session-only operation with bearer security fails the contract check (the bearer-documented rollback
  no longer counts as a mismatch).

## Mutation 2: guards swapped (`editorOnly, sessionOnly`)

3 of 35 failed: one row of "Only a session rolls back" and two rows of "A bearer token gets the session message on
rollback, not the role message" (the tokens that fail the role check now get the role message instead of the session
message).

## Restored

With `sessionOnly, editorOnly` back, both suites pass (35 of 35).
