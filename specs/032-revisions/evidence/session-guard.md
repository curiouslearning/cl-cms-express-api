# Evidence: the session-only scenarios fail without the session guard (spec 032 AC17, T009)

Run on 2026-11-21 against commit `06599dc` (T008), in the `node:22-bookworm-slim` gate container. The mutations
were made in the working tree only and never committed; `git status` was clean before (c) and after this record.

Command for every run:

```sh
npx jest --verbose src/features/revisions/__tests__/revisions.access.api.steps.ts src/shared/http/__tests__/contract.steps.ts
```

## (a) `sessionOnly` removed from `POST /api/revisions`

Mutation in `src/features/revisions/revisions.routes.ts`: `router.post('/', sessionOnly, editorOnly, …)` became
`router.post('/', editorOnly, …)` (and the now unused `requireSession()` constant and import were removed, so the
file still compiles).

Result: 7 failed, 15 passed, 22 total.

```text
    ✓ An editor's publish reaches the service (AC1) (253 ms)
    ✓ A contributor cannot publish (AC1) (136 ms)
    ✓ The request cannot choose the bucket (AC12) (138 ms)
    ✕ An edit token owned by an admin cannot publish (AC14) (120 ms)
    ✓ An anonymous caller cannot read the live revision (AC11) (125 ms)
    ✕ Only a session publishes (AC15) (117 ms)
    ✓ Only a session publishes (AC15) (110 ms)
    ✕ Only a session publishes (AC15) (120 ms)
    ✕ A bearer token gets the session message, not the role message (AC16) (123 ms)
    ✕ A bearer token gets the session message, not the role message (AC16) (110 ms)
    ✓ Anyone signed in can read the live revision (AC11) (108 ms)
    ✓ Anyone signed in can read the live revision (AC11) (107 ms)
    ✓ Every mounted route is documented (312 ms)
    ✓ Every documented route is mounted (210 ms)
    ✕ Each operation's security matches its mount's access level (195 ms)
    ✓ A route-level session guard makes its operation session-only (spec 024) (183 ms)
    ✓ Every operation says which roles may call it (177 ms)
    ✓ Each operation's roles match the role guard the server mounts (177 ms)
    ✓ Every operation with a path parameter documents the 400 for a malformed escape (177 ms)
    ✓ The MCP mount stays, and stays documented, when MCP_ENABLED is false (spec 021) (349 ms)
    ✕ Documenting a session-only operation with bearer security fails the contract check (spec 032 AC17) (175 ms)
    ✓ Documenting a session-only operation with bearer security fails the contract check (spec 032 AC17) (165 ms)
Tests:       7 failed, 15 passed, 22 total
```

Failed, as expected:

- AC15 Scenario Outline, example 1 (an `upload` bearer token of the editor): 403 with the role message instead of the
  session message.
- AC15 Scenario Outline, example 3 (an editor session plus an `edit` token of the editor): the token's `user` role
  passes the role check, so the request reached the service (422) instead of 403.
- AC16 Scenario Outline, both examples (`upload` tokens of a contributor and of an admin): the role message, not the
  session message.
- AC14 (an `edit` token of an admin): reached the service instead of 403.
- The existing contract scenario "Each operation's security matches its mount's access level": the route is now
  signed-in while the document says cookie only.
- Also (not predicted in tasks.md): the T008 negative scenario, example 1 (`bearerAuth, cookieAuth`). With the guard
  gone the server mounts the route as signed-in, which is exactly what that example documents, so the check reports
  nothing. Example 2 (`bearerAuth` only) still fails the check and passes.

## (b) The OpenAPI entry changed: `createRevision` without `security: [cookieAuth]` (the global bearer + cookie)

Route restored (`git checkout`). Mutation in `docs/openapi.yaml`: the two lines `security:` / `- cookieAuth: []`
of `createRevision` removed, so the operation falls back to the document's global security (bearer or cookie).

Result: 1 failed, 21 passed, 22 total.

```text
    ✓ An editor's publish reaches the service (AC1) (264 ms)
    ✓ A contributor cannot publish (AC1) (139 ms)
    ✓ The request cannot choose the bucket (AC12) (152 ms)
    ✓ An edit token owned by an admin cannot publish (AC14) (130 ms)
    ✓ An anonymous caller cannot read the live revision (AC11) (119 ms)
    ✓ Only a session publishes (AC15) (121 ms)
    ✓ Only a session publishes (AC15) (106 ms)
    ✓ Only a session publishes (AC15) (119 ms)
    ✓ A bearer token gets the session message, not the role message (AC16) (110 ms)
    ✓ A bearer token gets the session message, not the role message (AC16) (113 ms)
    ✓ Anyone signed in can read the live revision (AC11) (112 ms)
    ✓ Anyone signed in can read the live revision (AC11) (104 ms)
    ✓ Every mounted route is documented (327 ms)
    ✓ Every documented route is mounted (202 ms)
    ✕ Each operation's security matches its mount's access level (193 ms)
    ✓ A route-level session guard makes its operation session-only (spec 024) (191 ms)
    ✓ Every operation says which roles may call it (166 ms)
    ✓ Each operation's roles match the role guard the server mounts (172 ms)
    ✓ Every operation with a path parameter documents the 400 for a malformed escape (168 ms)
    ✓ The MCP mount stays, and stays documented, when MCP_ENABLED is false (spec 021) (367 ms)
    ✓ Documenting a session-only operation with bearer security fails the contract check (spec 032 AC17) (162 ms)
    ✓ Documenting a session-only operation with bearer security fails the contract check (spec 032 AC17) (195 ms)
Tests:       1 failed, 21 passed, 22 total
```

Failed, as expected: the existing contract scenario "Each operation's security matches its mount's access level"
(`POST /api/revisions: contract says signed-in, server mounts it as session`).

## (c) Everything restored

`git checkout -- docs/openapi.yaml` (the route was already restored); `git status` clean.

Result: 22 passed, 22 total.

## Scenarios that cannot fail under these mutations, by design

- **The AC15 anonymous row** (no credential → 401 `UNAUTHENTICATED`): the mount's `requireAuth` answers 401 before
  any route guard runs, with or without `sessionOnly`. It passed under (a) and (b).
- **The T008 negative scenario under the OpenAPI mutation (b)**: it builds its own copy of the contract and sets the
  bearer security itself, so changing the real entry does not change its input. It passed under (b). (Its red during
  T008's own Red step, when its steps did not exist yet, is not counted as evidence.)

The other scenarios of the two files (AC1, AC11, AC12 and the other contract checks) do not depend on the session
guard and passed under both mutations.
