# Quickstart

1. Link an app to engine `ftm` (`PATCH /api/apps/{id}` `{engineSlug: 'ftm'}`, admin).
2. Upload an engine ZIP for `ftm` holding `content-schema.json`; the answer's `schema.outcome` is `proposed`.
3. `GET /api/apps/{id}/schema/proposal`; save its `definition` with `POST /api/apps/{id}/schema/versions`
   (`importedFrom: {source: 'import-upload'}`); `DELETE /api/apps/{id}/schema/proposal`.
