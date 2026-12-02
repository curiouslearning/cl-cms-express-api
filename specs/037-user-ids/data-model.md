# Data model: user ids and deactivation (spec 037-user-ids)

## `users` (changed; migration `0030_user_ids`)

| Column | Type | Notes |
| --- | --- | --- |
| `email` | text, primary key | lower-cased (unchanged) |
| **`id`** | text, not null, default `gen_random_uuid()::text`, unique index `users_id_unique` | app-generated UUID v4; never changes |
| `role` | text | unchanged |
| `note` | text null | unchanged |
| `added_by` | text null | an email, unchanged (CLT-183) |
| `auto_add_manifest` | text null | unchanged |
| `created_at` | instant | when the current allowlist entry was added (a re-add sets it again) |
| **`deactivated_at`** | instant null | null = active |
| **`deactivated_by`** | text null | the removing admin's user id; null while active |

No foreign keys (spec 008).

## States

```
          add (new email)                remove
 (none) ─────────────────▶ active ─────────────────▶ deactivated
                             ▲                            │
                             └──────── add (same email) ──┘   same row, same id
```

## `UsersRepository` (changed)

| Method | Answers |
| --- | --- |
| `findAll()` | every row, active or not, by email |
| `findByEmail(email)` | the row, active or not (case-insensitive) |
| `findByIds(ids)` | the rows with those ids, any state, by email; unknown ids left out |
| `insert(row)` | the row; undefined when the email exists in any state |
| `update(email, patch)` | the active row after the patch; undefined when unknown or deactivated |
| `deactivate(email, { at, by })` | the row, now deactivated; undefined when unknown or already deactivated |
| `reactivate(email, entry)` | the row, active again with `entry` (role, note, autoAddManifest, addedBy, createdAt); undefined when unknown or active |
| `reassignAutoAddManifest(from, to)` | unchanged (all rows) |
| ~~`deleteByEmail`~~ | removed: users are never deleted |

## Ports and read models

- `CurrentUser`: `{ id, email, role, credential, profile? }` (`id` new, required).
- `UserRef`: `{ id, email, active }`; `UsersById = (ids: readonly string[]) => Promise<UserRef[]>`.
- `User` (API): `{ id, email, role, note, addedBy, autoAddManifest, createdAt }`.
- `SessionUser` (API): gains `id`.
