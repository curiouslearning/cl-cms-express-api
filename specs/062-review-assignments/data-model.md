# Data model: review assignments (slice 1)

Migration `0049_review-assignments`: two new tables, nothing changed in the existing ones. No foreign keys, as elsewhere.

## `review_assignments`

| Column | Type | Notes |
|---|---|---|
| `id` | text, primary key | UUID |
| `kind` | text | `asset`; `game` joins in slice 2 |
| `language_code` | text | |
| `title` | text | 1 to 200 characters |
| `checklist` | text | `text-audio`, `audio`, `text` (Q1) |
| `reviewer_id` | text | `users.id` |
| `due_on` | date | no time |
| `created_at`, `created_by` | instant, text | email, as the other `*_by` columns |
| `cancelled_at`, `cancelled_by` | instant, text, null | null while it runs |
| `seq` | identity | order of creation |

Indexes: `language_code`; `reviewer_id`.

## `review_assignment_checks`

| Column | Type | Notes |
|---|---|---|
| `id` | text, primary key | UUID |
| `assignment_id` | text | |
| `position` | integer | the item's place, 1 to 500; the same for all checks of one asset |
| `place` | integer | the check's place among its asset's: the text (0), then the recordings in the order of the letter's sounds |
| `asset_id`, `asset_type` | text | |
| `subject` | text | `text` or `recording` |
| `sound_id` | text, null | the letter's sound of a `recording` check |
| `verdict` | text, null | `ok`, `problem`, `skipped`; null while open |
| `comment` | text, null | required for `problem` and `skipped`, optional for `ok` |
| `audio_version_id` | text, null | the recording version that was answered about |
| `answered_at`, `answered_by` | instant, text, null | |

Unique: `assignment_id`, `asset_id`, `subject`, `sound_id` (nulls not distinct). Index: `assignment_id`, `position`.

An item is all checks of one asset in one assignment. Answering again overwrites the row; an earlier Yes or Problem is in
`library_reviews`, an earlier Skip is not kept. `ok` and `problem` never go back to `skipped`, so a check never says
Skipped while the state it set stands.

## Worked out, never stored

- **Done items**: assets with no open check. **Problems**: assets with a `problem`.
- **State**: `cancelled` when `cancelled_at` is set; else `done` when no check is open; else `overdue` when `due_on` is
  before today (UTC); else `open`.

## Lifecycle

- Rows are never deleted, except with their language (`deleteDependents` in `src/shared/data/repositories.ts`).
- Content copy: both tables are `LEFT_BEHIND` (they name people, who are not copied).
- Down: guards on both tables, then drops both. The states already set stay in `library_reviews`.

## What an answer writes to `library_reviews` (#40)

| Check | Yes | Problem | Skip |
|---|---|---|---|
| `text` | the asset: `nativeReviewed`, comment if any | the asset: `problemFound`, comment | nothing |
| `recording` | the version: `nativeReviewed`, comment if any | the version: `problemFound`, comment | nothing |
