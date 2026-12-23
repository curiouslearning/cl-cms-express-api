# Contract: `GET /api/audit-log`

Session only (decided 2026-12-19: a bearer token of any owner gets 403 "This action requires a signed-in session"); `x-roles: [admin]`.

Query: `limit` 1–200 (50), `offset` 0–2147483647 (0), `kind` one of `publish|rollback|promote|demote`, `from`, `to`
ISO 8601 date-times with offset (`from` ≤ `to`, else 400 `VALIDATION_ERROR`).

200: `{ "items": AuditEntry[], "total": n, "limit": 50, "offset": 0 }`, newest first. 400, 401, 403.

No other method is routed (404).

# Port: `AuditRecorder.record(input)`

`input = { kind, outcome, at: Date, actor: { userId, email }, revision, rollbackOf, languages, manifests, reason }`.
Never throws. #122 calls it for `promote` (Development → QA) and `demote` (QA → Development) with `revision: null`,
`rollbackOf: null`, `languages: [langCode]`, `manifests: [{ langCode, manifestId, version }]`.
