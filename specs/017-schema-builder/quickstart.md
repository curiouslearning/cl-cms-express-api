# Quickstart: CMS schema builder (verification walk-through)

Run against `npm run dev` (mock data, `X-Mock-User` test header) or the local stack. `$API` is the API origin; the
seeded FTM app and English starter content come from the fixtures. Expected results reference the contract
(`contracts/schema-builder-contract.md`).

1. **Legacy import happened**: `GET $API/api/apps/<ftm>` → `schemaRevision: 1`, `schemaStatus: "current"`;
   `GET …/schema` → `source: "legacy"` (the seed stores version 1 as a legacy import; a database migrated from 016
gets the same from the start-up import), `definition`
   equal to `src/features/apps/fixtures/ftm-definition.json`, and the 11 warnings of contract §3.2.
2. **Round trip**: `POST …/schema/import` with `{ "from": "upload", "schema": <ftm-content-schema.json> }` → `ok: true`,
   no `IMPORTED_AS_RAW`, same definition.
3. **Depth refusal**: `POST …/schema/check` with a definition nesting 9 containers → `ok: false`, `DEPTH_EXCEEDED`;
   the same with `POST …/schema/versions` → 422 `SCHEMA_DEFINITION_INVALID`.
4. **Suggestion**: `POST …/schema/check` with the FTM definition where `StoneText` is
   `{ "type": "reference", "to": ["grapheme"] }` and `PromptAudio` is `{ "type": "reference", "to": ["sound"] }` →
   `versionSuggestion.bump: "major"`, `suggested: "3.0.0"`, `breakingChanges` with `TYPE_CHANGED` at
   `/Levels/[]/Puzzles/[]/targetstones/[]/StoneText` and at `…/prompt/PromptAudio`. Changing only a title suggests
   `2.1.1`; adding an optional field suggests `2.2.0`. Saving with `schemaVersion: "2.0.0"` → 409
   `SCHEMA_VERSION_NOT_GREATER`; with `2.1.0` → 409 `SCHEMA_VERSION_TAKEN`; a check with `2.2.0` lists the warning
   `SCHEMA_VERSION_UNDERSTATES_CHANGE` (a save with it would be accepted with that warning).
5. **New version with references**: save it as `3.0.0` (`baseRevision: 1`) → 201, revision 2, `versionSuggestion` stored. The starter
   content now shows `schemaOutdated: true`.
6. **Author with references**: `PATCH` the starter content with `StoneText` values `{ "type": "grapheme", "id":
   "10000000-0000-4000-8000-000000000001" }` and `PromptAudio` values `{ "type": "sound", "id":
   "30000000-0000-4000-8000-000000000001" }` → 200, pinned to the new revision. `GET $API/api/public/contents/<id>` → each
   stone's `StoneText` is a public grapheme object (contract §6.1), each `PromptAudio` a public sound with its grapheme
   (§6.3), and the header `X-Content-Schema-Version: 3.0.0`.
7. **Strictness**: `StoneText: "a"` → 422 `CONTENT_INVALID`; an id of another language → `REFERENCE_WRONG_LANGUAGE`.
8. **Stale**: rename the phoneme of `a` (`PATCH /api/phonemes/<id>`) → the content shows `referencesOutdated: true`
   (`changed`); the public document is unchanged; `POST …/contents/<id>/resolve` → flag cleared, public document shows
   the new label.
9. **Delete guard**: `DELETE /api/graphemes/<a>` → 409 `REFERENCED`; `DELETE /api/graphemes/<a>/sounds/<a's sound>` →
   409; `GET /api/graphemes/<a>/usages` lists the content with grapheme and sound references; deleting the sound's
   audio → 204 and the content shows `referencesOutdated` (`changed`).
10. **Deprecated**: `POST …/schema/reload` (app URL serving a schema) → 200, a new version (`import-app-url`), headers
   `Deprecation` and `Link`.
11. **Never unresolved**: rename the phoneme of `a` again without re-resolving → the public document is still the old
    snapshot; a content seeded with references and no snapshot → `GET /api/public/contents/<id>` 409
    `CONTENT_NOT_RESOLVED`, with CORS; `curl -si -H 'Origin: http://localhost:5720'` on a 200 shows
    `Access-Control-Expose-Headers` containing `X-Content-Schema-Version`.
12. **Pinned definitions**: the version saved in step 5 (grapheme and sound references) has `publicSchema.$defs` ending
    with `cms-grapheme`, `cms-sound`, `cms-grapheme-sound` (contract §5.2 order; no `cms-word`), each equal to §5.3.
13. **Rollback rules**: `npm test` passes the 016 down check for `0014_schema_builder`; `npm run test:db` round-trips it.
