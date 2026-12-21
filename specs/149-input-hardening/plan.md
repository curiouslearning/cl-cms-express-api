# Implementation Plan: Input hardening: NUL refused, database errors logged without values, letter pictures checked

**Branch**: `149-input-hardening` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Summary

One shared helper, `src/shared/http/nul.ts`, finds U+0000 in any value (strings and keys, any depth, without
recursion) and gives the places as validation issues. REST: a middleware built from it runs in every mount's chain
after the body parser (a new `Mount.nulCheck`, false on the MCP and OAuth mounts) and answers `400
VALIDATION_ERROR`. MCP: the registry runs the helper before a tool's schema parse and answers `VALIDATION`. OAuth: its
text schemas refuse NUL, so each endpoint answers in its own shape. Logs: `errorFields` recognises drizzle's
`DrizzleQueryError` and any error whose cause is a pg driver error, and logs only identifiers. Pictures: image
signatures next to the audio ones in `media-types.ts`, checked in phonics' `accept`. No route, table, migration or
error code is added.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5, Zod 4
**Storage**: unchanged (no schema change, no migration)
**Testing**: Jest + jest-cucumber + supertest; `npm test` on the mocks, `npm run test:db` on Postgres 16
**Dependencies**: none new (`drizzle-orm` and `pg` are already runtime dependencies; the logger imports drizzle's
error class)
**Constraints**: the check must not overflow the stack on the deepest JSON the parser accepts; a refusal lists at
most 20 places, so a body full of NULs cannot make a large answer

## Design

- **`src/shared/http/nul.ts`**: `hasNul(text)`; `findNul(value, limit = 20): ValidationIssue[]`, an iterative walk
  (an explicit stack of `{ value, parent, key }`, the path rebuilt only for a place found), strings give
  `NUL_MESSAGE`, keys give `NUL_KEY_MESSAGE` at their object's path; `refuseNul(): RequestHandler` checks the raw path
  (`req.originalUrl` before `?`, `%00`), then `req.query`, then `req.body`, and throws `ValidationError(<part
  message>, issues)` for the first part holding one.
- **`src/app.ts`**: `Mount.nulCheck?: boolean` (default true; false for `/api/mcp`, `/api/oauth` and the two
  `/.well-known/oauth-*` documents). The chain becomes `guards, beforeBody, bodyParser, refuseNul (when on), router`.
- **`src/features/mcp`**: `mcp.errors.ts` gains `nulInput(issues)` (`VALIDATION`, "The input contains the NUL
  character (U+0000), which text cannot hold"); `mcp.registry.ts` `run` returns it before `inputSchema.safeParse`.
- **`src/features/mcp-oauth/mcp-oauth.validation.ts`**: `text(max)` and `required(name)` refine with `hasNul`.
  Register then answers `invalid_client_metadata` (or `invalid_redirect_uri`), the authorize routes their 400 page,
  token and revoke `invalid_request`, with no route change.
- **`src/shared/http/logging.ts`**: `isDatabaseError` adds `error instanceof DrizzleQueryError` and "its `cause` is a
  driver error" (a `severity` or `routine` string). The fields: name (`DrizzleQueryError` for the wrapper), the
  driver's `code`, `routine`, `table`, `column`, `constraint` when they are strings (the code falls back to the
  error's or its cause's own `code`, as today), the stack's frames at debug. `redact` sends an `Error` value through
  `errorFields(value, false).err`.
- **`src/shared/http/media-types.ts`**: `IMAGE_SIGNATURES` (PNG eight bytes, JPEG `FF D8 FF`, WebP `RIFF`…`WEBP`)
  and `checkImageContent`, sharing one private check with `checkAudioContent`; `phonics.media.ts` `accept` calls it
  for images.
- **Test helpers**: `test/support/api-steps.ts` starts an uploaded picture with its format's real header, as it does
  for audio; `phonics.service.steps.ts` gives each upload the head of its kind.

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | The helper is cross-cutting input validation in `src/shared/http` (no feature logic); `app.ts` only adds it to the mount chain; MCP and OAuth call it from their own folders |
| II. Strict types | No `any`; the walk works on `unknown`; issues are `ValidationIssue`; the driver fields are narrowed to strings |
| III. BDD, test-first | Each task writes its scenarios first and sees them fail (red), then implements (green) |
| IV. Validated boundaries | The point of the change: body, query and path refuse NUL before any route; errors stay `AppError`s in the envelope; MCP and OAuth keep their formats |
| V. Typed persistence | No schema change, no migration |
| VI. Green build | Fast mode per commit; the full gates once on the pushed head (and CI) |
| VII. Simplicity | One helper used three ways; one flag on `Mount`; no new dependency |
| VIII. Atomic commits | One commit per task, tasks sized so each is green alone |

## Project Structure

```
src/shared/http/nul.ts                                # new: hasNul, findNul, refuseNul
src/shared/http/__tests__/nul.service.feature (+ steps)   # new: the rule
src/shared/http/__tests__/nul.api.feature (+ api steps)   # new: REST wiring
src/app.ts                                            # Mount.nulCheck, the chain
src/features/mcp/mcp.errors.ts, mcp.registry.ts       # nulInput, the check before the parse
src/features/mcp/__tests__/…mcp.feature               # MCP wiring (languages_create)
src/features/mcp-oauth/mcp-oauth.validation.ts        # text() and required() refuse NUL
src/features/mcp-oauth/__tests__/mcp-oauth.api.feature    # OAuth wiring
src/shared/http/logging.ts                            # isDatabaseError, the fields, redact
src/shared/http/__tests__/logging.service.feature     # the wrapped driver error
src/shared/http/__tests__/logging.db.feature (+ db steps) # new: a query that fails on Postgres
src/shared/http/media-types.ts                        # IMAGE_SIGNATURES, checkImageContent
src/features/phonics/phonics.media.ts                 # accept checks pictures
src/shared/http/__tests__/media-types.service.feature # the image signatures
src/features/phonics/__tests__/phonics.api.feature    # the 415
src/features/library/__tests__/library.image.mcp.feature  # the MCP refusal row
test/support/api-steps.ts, src/features/phonics/__tests__/phonics.service.steps.ts  # real picture headers
docs/specs/DEVSPEC.md, docs/openapi.yaml, docs/specs/TESTSPEC.md, docs/specs/changes/149-*.md
```

## Complexity Tracking

None.
