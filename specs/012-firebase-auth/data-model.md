# Data model: Firebase Authentication sign-in

## `sessions` (changed, migration 0013)

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | text PK | no | unchanged |
| `email` | text | no | unchanged (allowlist email, lower case) |
| `created_at` | timestamptz | no | unchanged |
| `name` | text | **yes, new** | ID token `name`; null for mock sign-in |
| `picture` | text | **yes, new** | ID token `picture`; null for mock sign-in |

Existing rows get null. No other table changes. The M23 seed writes ordinary `users` rows
(`role: admin`, `note: 'Test environment admin (M23)'`, `addedBy: null`, `autoAddManifest: null`).

## Public types

- `Session` gains `firebase?: FirebaseWebConfig` (present iff `provider === 'firebase'`).
- `FirebaseWebConfig = { apiKey: string; authDomain: string; projectId: string; tenantId: string | null }`.
- `AuthProviderName = 'mock' | 'firebase'`.
