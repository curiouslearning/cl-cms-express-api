# Data model: audit log

## Table `audit_entries`

| Column | Type | Notes |
|---|---|---|
| `id` | text PK | `randomUUID()` from the service |
| `kind` | text, check in (`publish`, `rollback`, `promote`, `demote`) | |
| `outcome` | text, check in (`succeeded`, `failed`, `refused`) | |
| `at` | timestamp(3) tz | the caller's clock at the outcome |
| `actor_user_id` | text | `users.id`; no foreign key |
| `actor_email` | text | the email at the time |
| `revision` | integer null | the revision number; null when none was started (and for promote/demote) |
| `rollback_of` | integer null | rollback only |
| `languages` | json `string[]` | language codes, file order |
| `manifests` | json `{ langCode, manifestId, version }[]` | empty when not known |
| `reason` | json `{ code, message }` null | failed only |
| `seq` | bigserial | insertion order, for ties |

Index `audit_entries_at` on (`at`). No update, no delete.

## Public type `AuditEntry` (the route's item)

`{ id, kind, outcome, at (ISO), actor: { userId, email }, revision, rollbackOf, languages, manifests, reason }`.
