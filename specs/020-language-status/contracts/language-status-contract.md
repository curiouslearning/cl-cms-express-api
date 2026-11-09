# CLT-122 Language status: API contract (settled by the orchestrator; both projects implement exactly this)

Jira: CLT-122 "[CMS] F1 · Language registry: add "retired" state" (epic CLT-152).

## Decisions (from the user; do not reopen)
- Status is a single `varchar` column, not a soft-delete timestamp.
- Status values and the ONLY allowed transitions (a reusable state machine in the model layer):
  - draft -> active
  - active -> draft
  - draft -> retired
  - active -> retired
  - retired -> active
  Anything else (including same-status, and retired -> draft) is refused.
- UI labels: draft = "In setup", active = "Active", retired = "Retired".
- The state machine is a reusable, composable building block in the API (`src/shared/state-machine/`), not
  language-specific code. Languages is its first user; other models will reuse it later.

## Orchestrator decisions on the ticket's open questions
- New languages are created as `draft`. Existing rows become `active` (column default `'active'`).
- Any editor (EDITOR_ROLES, same as the other language writes) may change status. Retired languages can be
  reactivated (retired -> active).
- Retiring affects editorial surfaces only: retired languages are hidden from pickers and refused for NEW language
  manifests. Existing manifests, content and published output are untouched. Writes into a retired language's
  words/graphemes/library are NOT blocked in this ticket.
- DELETE keeps its current behaviour: hard delete when the language has no content; 409 when it has content. The 409
  message ends with: `; retire it instead`.
- Script: one of `Latin`, `Bengali`, `Arabic` (validated in code; varchar so new scripts need no migration).
  Direction: `ltr` | `rtl`. Both editable on create and update. Defaults `Latin` / `ltr`.
- Completeness counts (AC4): letters = graphemes, phonemes, words, sentences, taken from the language library
  registry's live rows (`library_assets` where `retired_at is null`, grouped by asset_type). "UI strings" (needs
  CLT-124) and "Native reviewed %" (no data source) are NOT in this ticket.
- Seeding from the English template is a separate, idempotent call, allowed only while the language is `draft`.
  It copies from language `en`:
  - every live English word -> a word in the new language with `text` = English text, `gloss` = English text,
    tags = English tags + `"template"`, no segments, no audio;
  - every live English sentence -> a sentence with `text` = English text, `gloss` = English text, no audio.
  Texts that already exist in the target language are skipped (so a retry is safe). Graphemes, phonemes and
  syllables are not copied (they are script-specific). If `en` does not exist, or the target is `en`, it copies
  nothing and still returns 200.

## Data model (cl-cms-express-api)
`languages` gets three columns (expand-only migration, defaults so the previous API image still works, with
`drizzle/down/<tag>.sql`):
- `status varchar(32) not null default 'active'`
- `script varchar(32) not null default 'Latin'`
- `direction varchar(3) not null default 'ltr'`

## Language resource (every endpoint that returns a Language)
Existing fields stay unchanged. New fields:
```json
{
  "status": "draft | active | retired",
  "allowedTransitions": ["active", "retired"],
  "script": "Latin | Bengali | Arabic",
  "direction": "ltr | rtl",
  "counts": { "graphemes": 0, "phonemes": 0, "words": 0, "sentences": 0 }
}
```
`allowedTransitions` is computed from the state machine for the current status, so the frontend never duplicates
the transition rules.

## Endpoints
- `GET /api/languages?status=draft,active` - optional comma-separated status filter; unknown values -> 400.
  No filter returns all languages (the Languages page). Pickers call it with `status=draft,active`.
- `GET /api/languages/:code` - unchanged path; includes the new fields.
- `POST /api/languages` - body adds optional `script` (default `Latin`) and `direction` (default `ltr`).
  Created status is always `draft` (`status` in the body is rejected, 400, strict schema).
- `PATCH /api/languages/:code` - body adds optional `script`, `direction`. `status` is NOT patchable here (400).
- `POST /api/languages/:code/status` - editor only. Body `{ "status": "active" }`.
  - 200 + the updated Language.
  - 404 unknown language. 400 invalid body / unknown status value.
  - 409 transition not allowed: `Cannot change language "<code>" from <from> to <to>`.
- `POST /api/languages/:code/seed-from-template` - editor only, no body.
  - 200 `{ "words": <created count>, "sentences": <created count> }`.
  - 404 unknown language. 409 when the language is not `draft`: `Language "<code>" is not in setup`.
- `DELETE /api/languages/:code` - unchanged, except the in-use 409 message ends with `; retire it instead`.
- Manifests: creating a language manifest, or changing a manifest's `langCode`, to a retired language -> 409
  `Language "<code>" is retired`.

## Frontend behaviour (cl-cms-react-app)
- Languages page: filter chips `All N · Active N · In setup N · Retired N`; table columns Language (display name,
  then `code · script`), Status (chip), Letters, Phonemes, Words, Sentences, the existing games columns, Actions.
  Note under the table: "Word counts show items in the language library; the target set is 500–1,000 words per
  language."
- Actions per row: Edit; one action per entry of `allowedTransitions` (draft->active "Activate", active->draft
  "Move to setup", ->retired "Retire", retired->active "Reactivate"); Delete. Retire asks for confirmation with the
  text: "A language with content is retired, not deleted: its assets stay in the language library and it
  disappears from pickers and new manifests." API 409 messages are shown to the user.
- Add/edit language form: Display name, Language code (helper text "Cannot be changed after creation", disabled on
  edit), Script select (Latin/Bengali/Arabic), Direction select (LTR/RTL), and on create only a checkbox
  "Seed asset lists from the English template" (calls seed-from-template right after a successful create, then
  reports the created counts). Button "Create language".
- Pickers hide retired languages: the global current-language picker (`src/features/current-language/`), the
  manifest language pickers / language checklist, and the words, graphemes and app-contents language selects. If
  the stored current language is retired, fall back to the first non-retired language.
- Direction is shown/used wherever text in that language is edited if a `dir` attribute is already supported;
  otherwise not in scope.
