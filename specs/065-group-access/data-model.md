# Data model: Group access and targeting (slice 1)

One generated expand-only migration (`0046_groups` on this branch; see the spec, "Merging the migration") adds two
tables, with its down guarded for both. No foreign keys, as elsewhere.

## `groups`

| Column | Type | Rule |
|---|---|---|
| `id` | text, primary key | UUID made by the app |
| `code` | text, not null, unique | 3 to 32 characters, `^[a-z0-9]+(-[a-z0-9]+)*$`; never changed |
| `name` | text, not null | Trimmed, 1 to 200 characters |
| `description` | text, not null, default `''` | At most 2000 characters |
| `status` | text, not null, default `'open'` | check `status in ('open', 'closed')` |
| `version` | integer, not null, default 1 | +1 per change that changes something |
| `created_at`, `updated_at` | instant, not null | |
| `created_by`, `updated_by` | text, not null | The editor's email, as on manifests |
| `seq` | bigserial | Insertion order, for ties |

## `group_manifests`

| Column | Type | Rule |
|---|---|---|
| `group_id` | text, not null | Primary key with `lang_code`: one manifest per language |
| `lang_code` | text, not null | The manifest's language, copied when given (a manifest's language never changes) |
| `manifest_id` | text, not null | Indexed: which groups list this manifest |
| `given_at`, `given_by` | instant, text, not null | |

## Rules

- Only a manifest of purpose `study`, `pilot` or `other` is stored.
- Status goes both ways, `open` and `closed`. A closed group refuses every other change. No row of `groups` is deleted.
- A language's delete removes its `group_manifests` rows and raises no group version; the language's own audit entry
  records it.
- List order: open groups first, then name in the root collation, then `seq`.
- Nobody's membership is stored anywhere.
