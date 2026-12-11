# Contract: `requirements_list_missing`

- **Requires**: `read`. **Annotations**: readOnly=true, destructive=false, idempotent=true.
- **Input** (strict): `engineSlug` (1 to 64), `coreSlug?` (1 to 64), `language` (1 to 64), `maxItemsPerRule?`
  (integer 1 to 200, default 50).
- **Output**: `{ engineSlug, coreSlug, languageCode, status, app, byType[], rules[] }` (see data-model.md).
  `status` equals `GET /api/requirements/<engine>[/cores/<book>]/check?language=<code>`'s.
- **Errors**: `NOT_FOUND` for an unknown engine, book or language (next step names `engines_list`,
  `engines_list_cores`, `languages_list`); `VALIDATION` for bad input.
