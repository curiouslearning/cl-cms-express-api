# Contract: `POST /api/revisions/{number}/rollback`

Request, success answer, statuses, error codes, `details` and messages are unchanged. Only the condition of one refusal
changes, in `docs/openapi.yaml`:

- **Before**: 409 `ROLLBACK_TARGET_LIVE` when `{number}` is the live revision.
- **After**: 409 `ROLLBACK_TARGET_LIVE` when `{number}` is the live revision and no revision with a higher number exists.

A client that never rolls back to the live revision sees no difference. `docs/openapi.yaml` stays the contract; this
file describes the change.
