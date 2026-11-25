# Data model: Editor routes (spec 035, CLT-213)

## Existing: `language_app_overrides` (spec 029, no schema change)

| Column | Type | Notes |
| --- | --- | --- |
| `lang_code` | text, PK part | |
| `app_key` | text, PK part | `<engine>` or `<engine>:<book>` |
| `state` | text, default `on` | check `on`, `off`, `removed` |
| `title` | text, null | trimmed on write; null = default title |
| `sort_order` | integer, null | 1…n from the last order write; null = no saved order |
| `updated_by` | text, null | the editor's email |
| `updated_at` | timestamptz | server clock |

Rule (AC8): a row exists only when `state <> 'on' or title is not null or sort_order is not null`.

Repository additions (`LanguageAppOverridesRepository`):

- `find(langCode, appKey) → record | undefined`
- `put(record)`: insert or replace the row of (language, app key)
- `remove(langCode, appKey) → boolean` (whether a row was deleted)
- `putMany(records)`: `put` for each, atomically (one transaction)

## New: `pending_pack_deletions` (content-items feature, migration `0029_pending_pack_deletions`)

| Column | Type | Notes |
| --- | --- | --- |
| `item_id` | text, PK | the deleted content item's id |
| `deleted_by` | text, not null | email of who deleted it (or `superseded clean-up`) |
| `deleted_at` | timestamptz, not null | |

No foreign key (the content item row is deleted). Not seeded. Down: guarded `DROP TABLE`.

Repository `PendingPackDeletionsRepository`:

- `add(record)`: insert; an existing id keeps its first record
- `findAll() → records`, by `deletedAt` then `itemId`
- `remove(itemIds) → number`

## Existing: `revisions` (spec 032, no schema change)

Repository addition: `findRecent(limit) → RevisionRecord[]` (with files), highest number first.

Derived (revisions feature, `revisions.references.ts`):

```ts
interface RevisionPackReferences {
  liveRevision: number | null; // the live revision's number
  live: Set<string>;           // pack ids the live revision uses
  recent: Set<string>;         // pack ids the last 10 revisions (plus the live one) use
}
```

## Object store

`ObjectStore.list(prefix) → string[]`: every key that starts with `prefix`, sorted.
