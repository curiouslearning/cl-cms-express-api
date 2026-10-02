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
  orchestrator report say which: 002 T004, 003 T002 and T005 (the module was written first), and the
  verification/coverage tasks whose behaviour already existed (002 T012, T021; 003 T011, T018, T019).
