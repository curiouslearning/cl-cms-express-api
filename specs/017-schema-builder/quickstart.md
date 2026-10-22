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
4. **New version with references**: save a 3.0.0 definition where `StoneText` is
   `{ "type": "reference", "to": ["grapheme"] }` (`baseRevision: 1`) → 201, revision 2. The starter content now shows
   `schemaOutdated: true`.
5. **Author with references**: `PATCH` the starter content with `StoneText` values `{ "type": "grapheme", "id":
   "10000000-0000-4000-8000-000000000001" }` → 200, `schemaRevision: 2`. `GET $API/api/public/contents/<id>` → each
   stone's `StoneText` is a public grapheme object (contract §6.1) and the header `X-Content-Schema-Version: 3.0.0`.
6. **Strictness**: `StoneText: "a"` → 422 `CONTENT_INVALID`; an id of another language → `REFERENCE_WRONG_LANGUAGE`.
7. **Stale**: rename the phoneme of `a` (`PATCH /api/phonemes/<id>`) → the content shows `referencesOutdated: true`
   (`changed`); the public document is unchanged; `POST …/contents/<id>/resolve` → flag cleared, public document shows
   the new label.
8. **Delete guard**: `DELETE /api/graphemes/<a>` → 409 `REFERENCED`; `GET /api/graphemes/<a>/usages` lists the content.
9. **Deprecated**: `POST …/schema/reload` (app URL serving a schema) → 200, a new version (`import-app-url`), headers
   `Deprecation` and `Link`.
10. **Rollback rules**: `npm test` passes the 016 down check for `0014_schema_builder`; `npm run test:db` round-trips it.
