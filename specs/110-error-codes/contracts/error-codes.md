# Contract: the `Error` schema's code list

The `code` enum of `components.schemas.Error.properties.error.properties.code` in `docs/openapi.yaml` after this
change: the 44 codes the API sends in the error envelope, read from the code at `9d981a3`. "New" marks the 19 this
change adds. Order in the enum: the generic codes, the shared codes, the codes listed before, then the apps and
requirements codes.

| Status | Code | Raised by | New |
|---|---|---|---|
| 400 | `VALIDATION_ERROR` | a `ZodError`, `ValidationError` | |
| 400 | `BAD_REQUEST` | `BadRequestError`; malformed percent-encoding; another middleware's 400 | |
| 400 | `MALFORMED_JSON` | the JSON body parser | |
| 400 | `MALFORMED_BODY` | a body that cannot be read | |
| 401 | `UNAUTHENTICATED` | `UnauthorizedError` (no or invalid credential) | |
| 401 | `UNAUTHORIZED` | another middleware's 401 (error handler, `CLIENT_ERROR_CODES`) | New |
| 403 | `FORBIDDEN` | `ForbiddenError`; another middleware's 403 | |
| 404 | `NOT_FOUND` | `NotFoundError`, unknown route; another middleware's 404 | |
| 409 | `CONFLICT` | `ConflictError`, `DuplicateError`; another middleware's 409 | |
| 409 | `REFERENCED` | `ReferencedError` (phonics, library, UI text) | New |
| 409 | `INVALID_TRANSITION` | `InvalidTransitionError` (the state machine) | New |
| 409 | `PUBLISH_RUNNING` | revisions | |
| 409 | `PUBLISH_TAKEN_OVER` | revisions | |
| 409 | `VERSION_IS_LIVE` | content items | |
| 409 | `ROLLBACK_TARGET_LIVE` | revisions | |
| 409 | `ROLLBACK_TARGET_NOT_PUBLISHED` | revisions | |
| 409 | `ENGINE_ALREADY_LINKED` | apps | |
| 409 | `CONTENT_VERSION_MISSING` | apps (`apps.service.ts`) | New |
| 409 | `CONTENT_NOT_RESOLVED` | apps (`apps.service.ts`) | New |
| 409 | `SCHEMA_REVISION_CONFLICT` | apps (`apps.schema-versions.service.ts`) | New |
| 409 | `SCHEMA_VERSION_TAKEN` | apps (`apps.schema-versions.service.ts`) | New |
| 409 | `SCHEMA_VERSION_NOT_GREATER` | apps (`apps.schema-versions.service.ts`) | New |
| 409 | `ACTIVATION_BLOCKED` | apps (`apps.schema-versions.service.ts`) | New |
| 409 | `REQUIREMENTS_REVISION_CONFLICT` | requirements (`requirements.service.ts`) | New |
| 413 | `PAYLOAD_TOO_LARGE` | `PayloadTooLargeError`, the body parser | |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `UnsupportedMediaTypeError`, the body parser | |
| 422 | `NOTHING_TO_PUBLISH` | revisions | |
| 422 | `MISSING_FILES` | revisions | |
| 422 | `V2_INVALID_FILE` | revisions | |
| 422 | `CONTENT_INVALID` | apps (`apps.service.ts`) | New |
| 422 | `SCHEMA_FETCH_FAILED` | apps (both services) | New |
| 422 | `SCHEMA_DEFINITION_INVALID` | apps (both services) | New |
| 422 | `IMPORT_FAILED` | apps (both services) | New |
| 422 | `SCHEMA_REVISION_UNKNOWN` | apps (`apps.service.ts`) | New |
| 422 | `CONTENT_VERSION_UNKNOWN` | apps (`apps.service.ts`) | New |
| 429 | `TOO_MANY_REQUESTS` | `TooManyRequestsError` (rate limits); another middleware's 429 | |
| 4xx | `CLIENT_ERROR` | another middleware's 4xx with no code of its own (error handler) | New |
| 500 | `INTERNAL_ERROR` | anything unexpected | |
| 500 | `CORRUPT_STATE` | `CorruptStateError` (a stored status the state machine does not know) | New |
| 503 | `SERVICE_UNAVAILABLE` | `ServiceUnavailableError` (Google sign-in keys, the pack store) | New |
| 503 | `STORAGE_UNAVAILABLE` | revisions | |
| 503 | `PUBLISH_WRITE_FAILED` | revisions | |
| 503 | `PUBLISH_INTERRUPTED` | revisions | |
| 503 | `PUBLISH_NOT_RECORDED` | revisions | |

The `code` property's description (FR-002), in substance: every code the API answers with; the contract test checks
that the API sends no other and that each one listed is sent; `UNAUTHORIZED` (a 401) and `CLIENT_ERROR` (any other
4xx without a code of its own) come only from errors other middleware raises, and the API's own refusals use the other
codes, a missing or invalid credential `UNAUTHENTICATED`.

Not in this list (not the envelope): MCP tool error codes (`TOOL_ERROR_CODES`), OAuth error bodies, MCP's JSON-RPC
transport errors, `RevisionWarning.code`, and a stored revision's `error.code` (`RevisionListItem`, free text).
