# Data model: Read the schema from an uploaded game

## `app_schema_proposals` (new, migration `0040_app-schema-proposals`)

| Column | Type | Notes |
|---|---|---|
| `app_id` | text, primary key | One proposal per app; no foreign key (spec 008) |
| `content_item_id` | text, not null | The engine upload that carried it |
| `engine_slug` | text, not null | The engine the app was linked to at the save |
| `definition` | json, not null | The converted `cms-definition/1` |
| `warnings` | json, not null | The import's warnings |
| `uploaded_by` | text, not null | The uploader's email |
| `created_at` | timestamp (3) with time zone, not null | |

Down: `-- guard: table app_schema_proposals`, `DROP TABLE`. The previous image never reads it. The content copy leaves
it behind (upload bookkeeping).
