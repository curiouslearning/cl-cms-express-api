# Research: MCP read-only publish status

## R1. Where the pending changes come from

- **Decision**: the v2 preview (`RevisionsService.preview`, `GET /api/revisions/preview`).
- **Rationale**: it is what the Publish page shows and exactly what `POST /api/revisions` would write (R-33).
- **Alternatives**: `GET /api/publishing/changes` (old model, R-37): measured against the old-model publish, which
  Manifest v2 never performs, and it returns uploaders' emails. Rejected.

## R2. "Live revision per language"

- **Decision**: each language whose file is in the live revision's files is live at that revision; the entry lists the
  app ids of that file. Languages the preview adds are listed with `live: null`.
- **Rationale**: every Publish and rollback rewrites every published language's file (DEVSPEC 25.2, 25.4), so a
  per-language "last changed" revision would need a history walk nobody asked for.
- **Alternatives**: walk `list` pages to find the last revision whose file for the language differed: more reads,
  unbounded; rejected (YAGNI).

## R3. Showing who published

- **Decision**: `{ userId, role, active }` from the users repository's `findByEmail` (removed users included), or
  null for an email it does not know.
- **Rationale**: the rule for new tool output is ids or roles, never staff emails; no existing tool shows `startedBy`.
- **Alternatives**: the email, as REST answers it (PIN P10 precedent for `uploadedBy`, `savedBy`): rejected for this
  field by the rule above.

## R4. Reusing the service

- **Decision**: `revisionsTools({ service, personOf, languageExists })` takes a `RevisionsService` built from the same
  deps object as the routes (`createRevisionsService(deps)`), with one shared `createV2Validator()` so the schemas
  compile once.
- **Rationale**: the routes and the tools apply the same rules (R-38), as `languageAppsTools(deps)` does.

## R5. Preview failure

- **Decision**: catch an `AppError` from `preview` (the 422 `V2_INVALID_FILE`), answer `pending: null` and
  `pendingError: { code, message }`; other errors propagate (`INTERNAL`).
- **Rationale**: the live status is still worth answering; the registry would otherwise map the 422 to `INTERNAL`.

## R6. Size

- **Decision**: optional `language`; no paging. The preview of all languages is already one REST answer the web app
  loads whole.
