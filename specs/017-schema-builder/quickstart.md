# Quickstart: CMS schema builder (verification walk-through)

Run against `npm run dev` (mock data, `X-Mock-User` test header; the API listens on `http://localhost:5713` with
`PORT` unset) or the local stack (API in a container on 3000). `$API` is the API origin; the seeded FTM app and English
starter content come from the fixtures. Expected results reference the contract
(`contracts/schema-builder-contract.md`).

1. **Legacy import happened**: `GET $API/api/apps/<ftm>` → `schemaRevision: 1` (active), `latestSchemaRevision: 1`,
   `schemaStatus: "current"`; `GET …/schema` → `source: "legacy"`, `active: true` (the seed stores version 1 as a
   legacy import; a database migrated from 016 gets the same from the start-up import), `definition` equal to
   `src/features/apps/fixtures/ftm-definition.json`, and the 11 warnings of contract §3.2. `GET …/schema/activations` →
   one activation of revision 1 by `system`, `previousRevision: null`. The starter content has one content version
   (`source: "adopted"` on a migrated database; the seed's own on the mock) for revision 1, `publicStatus: "served"`.
2. **Round trip**: `POST …/schema/import` with `{ "from": "upload", "schema": <ftm-content-schema.json> }` → `ok: true`,
   no `IMPORTED_AS_RAW`, same definition.
3. **Depth refusal**: `POST …/schema/check` with a definition nesting 9 containers → `ok: false`, `DEPTH_EXCEEDED`;
   the same with `POST …/schema/versions` → 422 `SCHEMA_DEFINITION_INVALID`.
4. **Suggestion (against the latest)**: `POST …/schema/check` with the FTM definition where `StoneText` is
   `{ "type": "reference", "to": ["grapheme"] }` and `PromptAudio` is `{ "type": "reference", "to": ["sound"] }` →
   `versionSuggestion.latest: "2.1.0"`, `bump: "major"`, `suggested: "3.0.0"`, `breakingChanges` with `TYPE_CHANGED` at
   `/Levels/[]/Puzzles/[]/targetstones/[]/StoneText` and at `…/prompt/PromptAudio`. Changing only a title suggests
   `2.1.1`; adding an optional field suggests `2.2.0`. Saving with `schemaVersion: "2.0.0"` → 409
   `SCHEMA_VERSION_NOT_GREATER` (`latestSchemaVersion: "2.1.0"`); with `2.1.0` → 409 `SCHEMA_VERSION_TAKEN`; a check
   with `2.2.0` lists the warning `SCHEMA_VERSION_UNDERSTATES_CHANGE`.
5. **Save does not activate**: save it as `3.0.0` (`baseRevision: 1`) → 201, revision 2, `active: false`,
   `latest: true`, `missingContentCount: 1`. `GET …/schema` is still revision 1; the starter's public document and
   `X-Content-Schema-Version: 2.1.0` are unchanged.
6. **Activation blocked**: `POST …/schema/versions/2/activate` → 409 `ACTIVATION_BLOCKED` with the starter content
   (`reason: "missing-version"`); `GET …/schema/versions/2/readiness` lists the same; as an editor → 403.
7. **Prepare for 3.0.0**: `POST …/contents/<starter>/versions/prepare` `{ "schemaRevision": 2 }` → 200, `ok: false`,
   `data` equal to the served version's document, an issue at every `StoneText` and `PromptAudio`. Fix them:
   `PATCH …/contents/<starter>` `{ "schemaRevision": 2, "basedOnVersionId": "<served id>", "data": <copy with StoneText
   { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001" } and PromptAudio { "type": "sound", "id":
   "30000000-0000-4000-8000-000000000001" }> }` → 200, a content version for revision 2. The public URL still serves
   the 2.1.0 document (`X-Content-Schema-Version: 2.1.0`). The content shows `versions` for revisions 1 and 2.
8. **Strictness**: `StoneText: "a"` for revision 2 → 422 `CONTENT_INVALID`; an id of another language →
   `REFERENCE_WRONG_LANGUAGE`; `schemaRevision: 9` → 422 `SCHEMA_REVISION_UNKNOWN`.
9. **Activate and switch back**: `POST …/schema/versions/2/activate` → 200; `GET $API/api/public/contents/<starter>` →
   each `StoneText` a public grapheme object (§6.1), each `PromptAudio` a public sound with its grapheme (§6.3),
   `X-Content-Schema-Version: 3.0.0`; `GET …/schema` is revision 2; `GET …/schema/activations` lists it with
   `previousRevision: 1`. Activate revision 1 → the public document is the 2.1.0 document again, byte for byte, header
   `2.1.0`; `GET …/contents/<starter>/versions` lists exactly the same versions as before both activations. Activate 2
   again for the next steps.
10. **Not served without a version**: create a content with `schemaRevision: 1` while 2 is active → its public URL 409
    `CONTENT_VERSION_MISSING`, `publicStatus: "missing-version"`, `schemaOutdated: true`; activating 1 is fine, activating
    2 again is blocked by it until it gets a version for 2. Delete it.
11. **Stale**: rename the phoneme of `a` (`PATCH /api/phonemes/<id>`) → the served content version shows
    `referencesOutdated: true` (`changed`); the public document is unchanged; `POST …/contents/<id>/resolve` `{}` → a new
    content version (`source: "re-resolve"`) for revision 2, flag cleared, public document shows the new label.
12. **Delete guard**: `DELETE /api/graphemes/<a>` → 409 `REFERENCED`; `DELETE /api/graphemes/<a>/sounds/<a's sound>` →
    409; `GET /api/graphemes/<a>/usages` lists the content's revision-2 version (`active: true`) with grapheme and sound
    references; activate revision 1 and the usage is still listed (`active: false`) and the delete still 409; deleting the
    sound's audio → 204 and the content version shows `referencesOutdated` (`changed`).
13. **Deprecated**: `POST …/schema/reload` (app URL serving a schema with a greater version) → 201/200, a new version
    (`import-app-url`), **not active**, headers `Deprecation` and `Link`.
14. **Never unresolved**: a content seeded with references and no content version → `GET /api/public/contents/<id>` 409
    `CONTENT_NOT_RESOLVED`, with CORS; `curl -si -H 'Origin: http://localhost:5720'` on a 200 shows
    `Access-Control-Expose-Headers` containing `X-Content-Schema-Version`.
15. **Pinned definitions**: version 2 (grapheme and sound references) has `publicSchema.$defs` ending with
    `cms-grapheme`, `cms-sound`, `cms-grapheme-sound` (contract §5.2 order; no `cms-word`), each equal to §5.3.
16. **Rollback rules**: `npm test` passes the 016 down check for `0014_schema_builder`; `npm run test:db` round-trips it.
17. **Ports**: with `PORT` unset, `npm run dev` listens on 5713; the container image still listens on 3000.
