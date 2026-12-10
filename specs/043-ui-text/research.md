# Research: UI text in the language library

Decisions behind the code, each with what was considered. The findings come from reading the parent app at `9c9c268`
and the API at `934e6fe` on 2026-12-09 (the work brief, section 5); the code was later moved to `26051ef`.

## R1. Its own table, in the shared registry

- **Decision**: a `ui_texts` table, and a `library_assets` row (type `ui_text`) per UI text, written in the same
  transaction, like syllables and sentences.
- **Rationale**: the registry gives stable keys, snapshots, usages and the library list for free. A UI text needs
  columns the other types don't have (the app key, its position, the English it was made from, the approval).
- **Alternatives**: reusing `sentences` (rejected: one text per language there, and 11 of the app's English texts
  repeat under different keys); a table outside the registry (rejected: no keys, snapshots or library list).

## R2. The library key comes from the app key

- **Decision**: `RegistryEntry.keyText` lets a type build its key from something other than its text. UI text uses its
  app key with dots as dashes: `common.tryAgain` → `fr.ui_text.common-tryagain`.
- **Rationale**: the key made from the text would collide for repeated texts and would change meaning with each
  wording. Keys are never reused, so a UI text deleted and created again gets `-2` (seen on 2026-12-10:
  `fr.ui_text.common-cancel-2`).
- **Alternatives**: the text (rejected, above).

## R3. The review state is worked out, not stored

- **Decision**: a translation stores `source_text` (the English it was made from or approved against) and
  `approved_at` / `approved_by`. Its state is: out of date when `source_text` differs from the English now (this
  wins); otherwise approved when `approved_at` is set; otherwise draft. A key with no row is missing.
- **Rationale**: a change of the English makes every translation out of date at once, with no write to them, and
  approving or rewording sets it right again.
- **Alternatives**: a stored state column (rejected: the import would have to update every language's rows in the
  same unit, and a missed update would leave a wrong state).

## R4. Approval needs a signed-in session

- **Decision**: `POST /api/ui-texts/{id}/approval` uses `requireSession()` before the editor check, as publishing and
  rollback do (R-05). It records the approver's email (like the other `*_by` columns) and the time, and sets
  `source_text` to the English now. It keeps `updated_at`.
- **Rationale**: Bernhard's rule (2026-12-09): Claude writes drafts, a person approves. A token, Claude's included,
  gets 403 (tried on 2026-12-10).
- **Alternatives**: a token scope for approval (rejected: it would let Claude approve its own drafts).

## R5. Import: a preview, then one unit

- **Decision**: the preview and the import share one planner (added, changed, unchanged, not in the file, new
  positions). The import runs it again inside a unit of work that holds the English language's lock, writes every row
  and the registry, and answers 409 if a conflicting write meets it. Strings the file lacks are kept and placed after
  the file's.
- **Rationale**: the file is the app's truth for English, but deleting what it lacks would also orphan translations;
  a person decides.
- **Alternatives**: deleting strings the file lacks (rejected, Bernhard's choice).

## R6. The export is written line by line

- **Decision**: `{`, then `  "<key>": "<text>"` per English key in English order, joined with `,\n`, then `}` and a
  final newline; each key and text through `JSON.stringify`.
- **Rationale**: `JSON.stringify` of an object moves keys that look like numbers to the front, which would break the
  English order. The format matches the app's own files, so a developer's diff stays small.

## R7. The game types are named apart

- **Decision**: `GAME_ASSET_TYPES` (the five types games know) next to `ASSET_TYPES` (those plus `ui_text`). The v2
  file's asset types, the language asset set, requirement rules and their MCP schemas use the game types.
- **Rationale**: adding `ui_text` to the one list would have put it in the published language file (its drift test
  fails) and in requirement rules.

## R8. The MCP bulk write applies the rules itself

- **Decision**: the `ui_text` adapter's `check` refuses English and reports a key without English or with other
  placeholders as a conflict; its `writeAssets` writes new and reworded translations as drafts with the English as it
  is at the apply.
- **Rationale**: `library_upsert_assets` writes rows through each type's `writeAssets`, not through the service.

## R9. Recordings are optional

- **Decision**: a UI text without a recording is never counted in `missingAudio`.
- **Rationale**: otherwise every language would show 139 missing recordings.

## R10. Placeholders and spaces

- **Decision**: a placeholder is `{` word characters `}`, the pattern the app replaces. A text is NFC-normalized and
  otherwise kept exactly, spaces at its ends included, for UI text only.
- **Rationale**: `parent.ofGoalMin` (`" of {goal} minutes"`) starts with a space the app shows; the other library text
  fields trim.
