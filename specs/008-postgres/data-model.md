# Data model: Local PostgreSQL data source

Tables mirror the mock repositories one to one. Conventions (research.md R3–R7):

- Column names are `snake_case`; TypeScript properties stay the existing camelCase record fields.
- Dates: `timestamp(3) with time zone`, read and written as `Date`.
- Ids: `text`, application-generated. No foreign keys (the mock enforces none; services keep references consistent).
- `seq`: `bigserial`, insertion order for tables whose list order can tie. Never part of a record type.
- Record types: `<X>Record = typeof <table>.$inferSelect` (minus `seq`), declared in `<feature>.repository.ts`
  (constitution II). Both the mock and the Postgres repository use them.

## engines

| Table | Column | Type | Notes |
|---|---|---|---|
| `engines` | `slug` | text PK | |
| | `title`, `url_template`, `user_type` | text not null | |
| | `has_core_level` | boolean not null | |
| | `orientation` | text not null | `portrait` \| `landscape` \| `auto` |
| | `created_at` | timestamptz(3) not null | |
| `cores` | `engine_slug`, `slug` | text, PK (`engine_slug`, `slug`) | |
| | `title` | text not null | |
| | `created_at` | timestamptz(3) not null | |
| | `seq` | bigserial | upsert gives a new `seq` (the mock moves a replaced core to the end) |
| `engine_slugs` | `slug` | text PK | permanent reservation |
| | `created_by` | text null | |
| | `created_at` | timestamptz(3) not null | |
| `core_slugs` | `engine_slug`, `slug` | text, PK (`engine_slug`, `slug`) | |
| | `created_by` | text null | |
| | `created_at` | timestamptz(3) not null | |

## languages

| Table | Column | Type | Notes |
|---|---|---|---|
| `languages` | `code` | text PK | |
| | `tag_id`, `display_name`, `display_name_native`, `language_in_english_name`, `description` | text not null | |
| | `created_at` | timestamptz(3) not null | |

## content-items

| Table | Column | Type | Notes |
|---|---|---|---|
| `content_items` | `id` | text PK | |
| | `kind` | text not null | `engine` \| `core` \| `lang` |
| | `engine_slug`, `book_slug`, `lang_code` | text not null | `""` when not applicable |
| | `version` | integer not null | |
| | `status` | text not null | `development` \| `production` |
| | `filename`, `storage_key`, `version_notes` | text not null | |
| | `size` | bigint (number) not null | bytes |
| | `icon_storage_key`, `uploaded_by`, `promoted_by`, `demoted_by`, `last_promoted_by` | text null | |
| | `promoted_at`, `demoted_at`, `last_promoted_at` | timestamptz(3) null | |
| | `created_at` | timestamptz(3) not null | list order: newest first, ties by `seq` |
| | `seq` | bigserial | |
| | index | (`kind`, `engine_slug`, `book_slug`, `lang_code`) | the logical item: version allocation, superseded scans |
| `content_item_versions` | `kind`, `engine_slug`, `book_slug`, `lang_code` | text, PK (all four) | the logical item |
| | `last_version` | integer not null | highest version handed out |
| `upload_claims` | `key` | text PK | scoped idempotency key |
| | `owner` | text not null | request id holding it |
| | `claimed_at` | timestamptz(3) not null | stale after 15 minutes unless done |
| | `item_id`, `fingerprint` | text null | both set once done |

`nextVersion(key)` = `max(last_version, highest existing version) + 1`, stored back in one statement.

## manifests

| Table | Column | Type | Notes |
|---|---|---|---|
| `manifests` | `id` | text PK | |
| | `type` | text not null | `language` \| `other` |
| | `name`, `lang_code`, `display_name`, `display_name_native`, `description` | text not null | |
| | `enabled` | boolean not null | |
| | `entries` | json not null | `ManifestEntry[]` |
| | `updated_by` | text null | |
| | `created_at`, `updated_at` | timestamptz(3) not null | |
| | `seq` | bigserial | ties on (`type`, `name`) |

## users

| Table | Column | Type | Notes |
|---|---|---|---|
| `users` | `email` | text PK | lower-cased by the service |
| | `role` | text not null | `admin` \| `user` \| `contributor` |
| | `note`, `added_by`, `auto_add_manifest` | text null | |
| | `created_at` | timestamptz(3) not null | |
| | index | `auto_add_manifest` | reassignment on manifest delete |

## mcp-tokens

| Table | Column | Type | Notes |
|---|---|---|---|
| `mcp_tokens` | `id` | text PK | |
| | `owner_email`, `name`, `permission`, `token_hash`, `last4` | text not null | `permission`: `edit` \| `upload` |
| | `created_at` | timestamptz(3) not null | |
| | `seq` | bigserial | ties on (owner, `created_at`); first match for a hash |
| | index | `token_hash`, `owner_email` | bearer lookup on every request; delete by owner |

## publishing

| Table | Column | Type | Notes |
|---|---|---|---|
| `publishing_state` | `id` | integer PK, check `id = 1` | single row |
| | `cms_bucket`, `public_bucket` | json not null | `BucketInfo` |
| | `base_url`, `public_base_url` | text not null | |
| | `cdn_enabled` | boolean not null | |
| | `last_publish_at` | timestamptz(3) null | |
| | `rebuild_state` | text not null | |
| | `rebuild_running`, `rebuild_scheduled` | boolean not null | |
| | `rebuild_mode`, `rebuild_phase`, `rebuild_current_item`, `rebuild_error` | text null | |
| | `rebuild_pending_reasons` | json not null | `string[]` |
| | `rebuild_request_id`, `rebuild_completion_id` | integer not null | |
| | `rebuild_started_at`, `rebuild_finished_at` | timestamptz(3) null | |
| | `rebuild_last_result` | json null | `RebuildSummary` |
| | `publish_state` | text not null | |
| | `publish_running` | boolean not null | |
| | `publish_intended_revision`, `publish_represented_revision` | integer not null | |
| | `publish_running_revision` | integer null | |
| | `publish_started_at`, `publish_finished_at`, `publish_failed_at` | timestamptz(3) null | |
| | `publish_error` | text null | |
| | `publish_last_result` | json null | `PublishSummary` |

`DeliveryRecord` stays the port's type (it is the publisher's state, not a row); the repository maps the row to it.

## session

| Table | Column | Type | Notes |
|---|---|---|---|
| `sessions` | `id` | text PK | opaque cookie value |
| | `email` | text not null | |
| | `created_at` | timestamptz(3) not null | |

## previews

| Table | Column | Type | Notes |
|---|---|---|---|
| `previews` | `token` | text PK | capability |
| | `item_id`, `channel`, `cache_key` | text not null | |
| | `zips` | json not null | `PreviewZip[]` |
| | `created_at`, `expires_at` | timestamptz(3) not null | an expired row is deleted when looked up |

## Seed data

`db:seed` inserts, with "do nothing on conflict": engines, cores, engine and core slug reservations
(`enginesFixtures()`), languages, content items, manifests, users, MCP tokens and the publishing state. Sessions,
previews, upload claims and version counters start empty, as in the mock.
