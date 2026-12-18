# Research: MCP admin tools (#113)

## R1. Where the owner's role comes from

- **Decision**: the principal resolver (`principalOf` in `mcp-tokens.principal.ts`) already re-reads the owner's
  allowlist entry on every request; it adds `ownerRole: owner.role` to the principal. The registry's
  `authenticate` copies it into `ToolContext.ownerRole`.
- **Rationale**: "read at call time" is then free (MCP is stateless: one authentication per request), and a demoted or
  removed owner is seen on the next call, as for the existing levels.
- **Alternatives**: raise the `edit` cap to the owner's role (`TOKEN_ROLE.edit = 'admin'`) — rejected: it would also
  open REST's admin-only routes to bearer tokens and change what `ctx.role` means to every tool (snapshot authors).

## R2. The `admin` level

- **Decision**: `Requires = 'read' | 'upload' | 'edit' | 'admin'`; `mayCall(ctx, 'admin')` is
  `ctx.permission === 'edit' && ctx.ownerRole === 'admin'`. `listTools` and `callTool` already filter through
  `mayCall`. The write bucket charges every tool that is not `read`, so no change there.
- **Unknown names**: `callTool` answered `NOT_FOUND` to every caller who may call `edit` tools; it now answers
  `NOT_FOUND` only when `mayCall(ctx, 'admin')`, so a user's edit token cannot tell a hidden admin tool from a missing
  one (the registry's own rule, "a caller that is denied some tools cannot tell a hidden tool from a missing one").

## R3. Inputs: REST's schemas

- `z.toJSONSchema` converts `definitionSchema` and `rulesSchema` (checked by a probe: 6.4 kB and 1.5 kB of JSON
  Schema), so the tool inputs reuse them through `.shape`. REST's `jsonObject` (a `z.custom`) cannot be described, so
  an uploaded schema is `z.record(z.string(), z.unknown())`, as `app_contents_*` do for `data`.
- The requirements file schema (`formatVersion: 1`, `note`, `rules`) is exported from `requirements.validation.ts`
  (it was module-private) so the import tool takes the same shape `parseRequirementsFile` parses.

## R4. Errors

- Apps: `SCHEMA_DEFINITION_INVALID`, `SCHEMA_FETCH_FAILED` and other 422s → `VALIDATION` with REST's message and
  details (as `refused` in `apps.tools.ts`). 409s (name or engine taken, stale base revision,
  `ACTIVATION_BLOCKED`, an app with documents) are `CONFLICT` with their details through the core mapping. Not found →
  `NOT_FOUND` with "Call apps_list …".
- Requirements: `ValidationError` (duplicate keys, unknown "used by" app), `NotFoundError` (unknown engine, book,
  language, revision), `CodedConflictError` (stale base revision) map through the core; `NOT_FOUND` gets "Check the
  engine and book with engines_list and engines_list_cores".

## R5. Size limit

- A definition or uploaded schema above `APPS_DOCUMENT_MAX_BYTES` (REST's `/api/apps` body limit) is refused with
  `VALIDATION` before the service is called, measured as compact JSON (as `withinLimit` in `apps.tools.ts`).

## R6. Outputs

- App: `GET /api/apps/:id`'s `App` (summary fields, `schema`, `createdBy`, `schemaUrl`, `schemaFetchedAt`,
  `schemaProblems?`). Schema version: the existing `schemaVersionOutputSchema` (+ `created` on save). Check and
  import: `CheckResult` / `ImportResult`. Requirements version: `VersionView` with `savedAt` as an ISO string; the
  dry run reuses `requirementsCheckOutput`.
