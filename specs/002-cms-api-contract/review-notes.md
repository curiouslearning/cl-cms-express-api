# Review notes for the 002 / 003 / 004 branches

## Early commits do not build from a clean checkout (QA D5, not fixable without rewriting history)

`src/shared/data/repositories.ts`, the registry that `src/app.ts`, `src/server.ts` and the tests import, was never
committed until **002 T018** (`419a28c`). The original `.gitignore` rule `data/` (meant for the SQLite folder at the
root) also matched `src/shared/data/`.

These commits do **not** compile from a clean checkout:

| Commit | What |
|---|---|
| `168ad31` (main) | pre-Spec Kit baseline |
| `332e9a8` (main) | 002 spec artifacts (docs only) |
| `77f3827` | 002 docs: userType |
| `479a3bd` … `6368b7b` | 002 T001–T004 |

From `419a28c` (T018) on, every commit contains the file and passes the gates.

To check out and build one of the commits above, copy `src/shared/data/repositories.ts` from `419a28c` into the
working tree. Its T004 content (the `sessions` registration) is a superset of what the earlier commits need.

Consequences for reviewers:
- **T004 is split** across `6368b7b` (the session feature) and `419a28c` (T018: the registry file, including T004's
  `sessions` registration). Review them together. Reverting T004 alone also needs a manual edit of the registry.
- History is deliberately not rewritten (constitution Principle VIII, decision D5). When the series merges, the
  merge commit is green.
- The `.gitignore` rule is now `/data/` (root only).

## Other known history notes

- **003 T012** (`0431a4a`) contains only the `docs/openapi.yaml` part of the task. An edit script failed before
  writing the quickstart changes. **003 T013** (`b2c3576`) completes it.
- **004 T010** (`6d6e0d2`) was committed with a lint error in a test step, so that commit is not lint-green.
  **004 T011** (`0a658db`) restores the gate.
- Some tasks did not observe the failing ("Red") run before the code existed. Their tasks.md entries and the
  orchestrator report say which: 002 T004, 003 T002 and T005 (the module was written first), 003 T016 part 1 (the
  awaited release; with the synchronous mock the scenario passed either way, and T023 later proved it with a
  delayed release), and the verification/coverage tasks whose behaviour already existed (002 T012, T021; 003 T011,
  T018, T019).

## Remaining idempotency gap: needs a transaction in B-LATER-1

The upload fence (003 T016, T022, T025) checks that a request still owns its Idempotency-Key claim at three points:
1. before allocating a version;
2. before the first blob write;
3. after every blob write, just before the insert.

Engine and book settings are applied only **after the last fence** (003 T025; before that, T022 applied them right
after fence 1). So a takeover detected at any fence, or a failed blob write, changes no settings and, for a first
engine upload, creates no engine.

Each check is still a separate read, so the gap is not closed:
- **Fence 1 → fence 3 is not a short window.** Between them the request allocates a version and writes the ZIP and
  the icon to the object store, which is real asynchronous file I/O with the local store (and network I/O with a
  cloud store). A takeover can land at any point in it. Fences 2 and 3 catch a takeover that happens before them, at
  the cost of deleting the blobs already written.
- **Fence 3 → claim completion is still check-then-act.** The settings upsert, the insert and `complete` run one
  after another, each awaited. A takeover that lands after fence 3 is only detected when `complete` returns false,
  after the settings and the row are written. The row is never replayed, but it stays.
- An insert failure after the settings upsert leaves the settings applied: the mocks have no rollback.

**Requirement for the real repositories (B-LATER-1):** run the **settings upserts, the insert and the claim
completion in one database transaction**, with the claim ownership verified in that same transaction (claim row
locked with `SELECT … FOR UPDATE`, or an owner-conditional `UPDATE … WHERE owner = $1` whose row count is checked).
Version allocation belongs in it too, backed by a unique constraint on
`(kind, engine_slug, book_slug, lang_code, version)`. Keep the blob writes outside the transaction, under the item
id, and delete them if it rolls back. Only then does a takeover after fence 3 change nothing.

## How to review and merge

The branches are stacked: `main` ← `002-cms-api-contract` ← `003-content-uploads-assets` ←
`004-production-hardening`. Later QA fixes were committed on top of the stack, not on the branch whose spec they
belong to:

| Branch | Contains | Only on `004-production-hardening` |
|---|---|---|
| `002-cms-api-contract` | 002 T001–T018 | 002 T019–T024 |
| `003-content-uploads-assets` | 002 T001–T018, 003 T001–T013 | 003 T014–T029 |
| `004-production-hardening` | everything above, plus 004 T001–T018 | — |

So **merge the stack as `004-production-hardening`**. Merging `002-cms-api-contract` or
`003-content-uploads-assets` alone ships those features without their QA fixes (for example the upload fence and
uploader-scoped idempotency claims from 003 T015/T016, the console bridge from 003 T017/T020/T026, the 400 for
malformed escapes from 003 T021, and the role-guard contract check and tampered-cookie coverage from 002 T019/T021).

Review each spec's commits by the task ID in the subject together with the `Spec:` trailer, which names the spec.
Task IDs repeat across specs (002, 003 and 004 each have a T014–T017), and commits of different specs interleave on
`004-production-hardening`.

**Reverting: only strict newest-first is clean.** Each task is one commit, but in this interleaved stack a task
commit reverts without conflicts only if every commit after it has been reverted first, in history order
(newest first). Reverting an older task on its own conflicts, whichever spec it belongs to. This was checked in a
scratch clone of `337286a`: the last ten commits revert cleanly newest-first. Reverted alone, `95c1965` (003 T022),
`ed92393` (002 T022), `410d0b5` (004 T016) and even `2741dec` (003 T028) each conflict. Two reasons:
- **`tasks.md` appends.** Every task appends its entry to the end of its spec's `tasks.md`, so the next task of the
  same spec edits the same lines. Reverting an earlier entry conflicts with every later entry.
- **Shared composition files.** Tasks of different specs change the same files. The main couplings across specs:
  - `src/shared/http/logging.ts`: 004 T003, T010, T015, T016, T017, T018.
  - `src/shared/http/error-handler.ts`: 004 T003, 003 T021, 004 T016.
  - `src/features/previews/previews.html.ts`: 003 T017, T020, T026, T029.
  - `src/features/content-items/content-items.uploads.ts` and its fence tests: 003 T015, T016, T022, T025.
  - The architecture check (`src/features/__tests__/architecture.*`): 004 T012, 003 T024, T027.
  - `docs/openapi.yaml`: tasks of all three specs.
  - `test/support/api-steps.ts`: tasks of all three specs.
  - `src/app.ts` and `src/shared/data/repositories.ts`: features of all three specs.
  - This file: 002 T022, 003 T022, 002 T023 and T024.

So the constitution's "every task can be undone with `git revert <sha>` without conflicts" (Principle VIII) holds
here **only in history order**. Undoing one older task means reverting everything after it, or a manual revert
that resolves the `tasks.md` and shared-file conflicts. This is input for the constitution decision (M9):
- keep the rule as "revertable newest-first";
- or make `tasks.md` updates and shared composition-file edits separate commits;
- or accept manual conflict resolution for out-of-order reverts.

## Accepted known issue

- **Partial token on an unresolved 404 path.** On a path that does not resolve to a preview route (a 404), part of
  a token (under the 32-character token-shape threshold, for example about half a token) can appear in the logged
  path. A fragment that short is not a working capability. QA accepted it as-is (minor 3).
