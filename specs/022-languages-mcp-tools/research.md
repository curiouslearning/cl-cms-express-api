# Research: Languages MCP tools

**Jira**: [CLT-156](https://curiouslearning.atlassian.net/browse/CLT-156) | **Spec**: [spec.md](spec.md)

## R1. Where the status-change tool builder lives, and what it imports

**Decision**: `src/shared/state-machine/state-machine.tools.ts` exports `changeStatusTool(options): RegisteredTool`,
re-exported from `src/shared/state-machine/index.ts`. It imports `defineTool` and the tool types from
`@/features/mcp` (the public index only).

**Rationale**: the ticket fixes the location. The architecture test allows any file to import a feature's public
index; `src/shared/db/*` already does. The MCP registry does not import `src/shared/state-machine`, so there is no
cycle, and the "mcp imports no feature" scenario is unaffected.

**Alternatives**: returning a plain definition for the caller to pass to `defineTool` (more ceremony at every call
site, same coupling to the types); putting the builder in `src/features/mcp` (would make the registry know about state
machines, against spec 021's "registry imports nothing domain-specific").

## R2. Builder options

```ts
changeStatusTool({
  domain: 'languages',               // name: `${domain}_change_status`
  noun: 'language',                  // used in the title and description
  machine: languageStatus,           // states, moves, labels, confirm texts
  id: z.object({ code: languageCodeSchema }),   // pluggable id input (a ZodObject)
  changeStatus: ({ code }, to) => service.changeStatus(code, to),
  output: languageOutputSchema,
  description: '…domain text: what retiring does…',  // optional, placed before the generated part
  blockedTargets: { states: ['published'], reason: '…' }, // optional, not used by languages
  subject: { field: 'languageCode', of: ({ code }) => code }, // optional, for the write log
})
```

- Input schema: `id.extend({ status: machine.schema }).strict()`.
- Annotations: `readOnlyHint: false`, `destructiveHint: false` (a status move is reversible by the machine or is a
  workflow step; a domain that needs it can pass `destructive: true`), `idempotentHint: false` (repeating a move is
  refused: X → X is not a move). `requires` defaults to `edit`.
- Description (generated): the domain text, then "Statuses: draft (In setup), active (Active), retired (Retired, not
  offered in pickers)." then "Allowed moves: draft → active (Activate); … draft → retired (Retire: <confirm text>); …"
  then, when targets are blocked, "Not available to AI clients: <states> (<reason>)." and finally "A move that is not
  listed is refused with CONFLICT naming the allowed moves."

## R3. Refusal text

**Decision**: the builder catches `InvalidTransitionError` (409 `INVALID_TRANSITION`, details `{ from, to, allowed }`)
and rethrows one with the same code and details and the message `"<original>. From <from> it can move to: <to>
(<label>), …"`, or `"<original>. <from> is a final state: it cannot move"` when `allowed` is empty. The labels come
from `machine.describe()`. The registry maps the 409 to CONFLICT and appends its hint. Every other error passes through.

**Rationale**: the REST message ("Cannot change language "es" from retired to draft") does not name the alternatives;
the ticket requires the tool error to. The details stay as REST sends them.

## R4. Blocked targets

**Decision**: a blocked target is refused before the service is called with `ForbiddenError` (→ FORBIDDEN): `Moving a
<noun> to <state> is not available to AI clients: <reason>`. The `status` enum still lists every state (it is the
machine's), and the description names the blocked ones.

The FORBIDDEN carries its own next step (`withNextStep`, R10): "A person makes this move in the CMS; no token can make
it through MCP.", never the generic "ask an admin for a token" hint, since no token lifts it (T009, QA finding 3).

**Rationale**: FORBIDDEN says "this caller may not", which is the truth; CONFLICT would invite a retry after "reading
the current state". Keeping the full enum keeps the input the machine's and lets the refusal explain itself instead of
a bare Zod enum error.

## R5. Write log subjects (registry extension)

**Decision**: `ToolContext.touched(ids, as?)` keeps its signature; `as` widens from `'snapshotId'` to
`TouchedField = \`${string}Id\` | \`${string}Code\``. Without `as`, ids are asset ids (unchanged). The registry keeps
`assetIds` plus a map of named subjects; the write line is `{ tool, tokenId, assetIds, ...subjects, ok }`, where a
subject with one value is a string and with several a list. A field name must match `^[a-z][a-zA-Z0-9]*(Id|Code)$` and
not be a reserved field (`tokenId`); anything else throws (a programming error: the call answers INTERNAL and the cause
is logged).

**Rationale**: generic (CLT-157 adds `manifestId` by calling `ctx.touched([id], 'manifestId')`, no registry change);
library lines are byte-for-byte as before (one snapshot id → `snapshotId: "<id>"`); the shape rule keeps arbitrary
keys (an `email`, a `msg` that would overwrite the line's message) out of the log.

**When languages tools record the code**: before calling the service, so a refused attempt (refused move, delete in
use, duplicate create) still names its language; `ok` tells success from failure. The code has already passed
`languageCodeSchema` (lowercase letters, digits, hyphens, ≤ 64), so it cannot carry personal data.

## R6. `languages_create` with `seedFromTemplate`

**Decision**: create through `service.create`; when `seedFromTemplate` is true, call `service.seedFromTemplate(code)`
and then `service.get(code)` so the returned counts include the seeded rows. Output `{ language, seeded }` with
`seeded: null` when not asked. If seeding throws an `AppError`, the tool throws a `ConflictError`: `Language "<code>"
was created as a draft, but seeding it from the template failed: <reason>. Call languages_seed_from_template to retry
(seeding skips what is already there)`. A non-`AppError`, or an `AppError` with a 5xx status (`CorruptStateError`, `ServiceUnavailableError`, ...),
passes through (INTERNAL, cause logged): only a refusal (4xx) is reworded (T007, QA finding 1).

**Rationale**: the create cannot be undone silently and must not be retried into "already exists"; seeding is
idempotent, so the retry is safe.

**Input schema**: `createLanguageSchema.extend({ seedFromTemplate: z.boolean().default(false) })`, still strict, so
`status` is refused as an unknown key (as REST does).

## R7. Output shapes

`languages_list` → `{ languages: Language[] }` (unchanged); `languages_get`, `languages_update`,
`languages_change_status` → the `Language` (as REST); `languages_seed_from_template` → `{ words, sentences }`;
`languages_delete` → `{ deleted: true, code }`. One `languageOutputSchema` in `languages.tool-schemas.ts` with
`status`, `allowedTransitions`, `script` and `direction` as enums from the machine and the constants.

## R8. Annotations

| Tool | requires | readOnly | destructive | idempotent |
|---|---|---|---|---|
| `languages_list`, `languages_get` | read | true | false | true |
| `languages_create` | edit | false | false | false |
| `languages_update` | edit | false | false | true |
| `languages_change_status` | edit | false | false | false |
| `languages_seed_from_template` | edit | false | false | true |
| `languages_delete` | edit | false | true | false |

## R9. Tests on mock and Postgres

MCP scenarios live in `src/features/languages/__tests__/languages.*.mcp.feature`, bound by `*.mcp.api.steps.ts`, so
`npm test` runs them on the mocks and `npm run test:db` on Postgres (jest.db.config matches `*.api.steps.ts`). The
builder's reuse scenarios (dummy review machine) are service-level, in `src/shared/state-machine/__tests__/`, against
a real `createMcpRegistry` with a fake principal resolver. The authorization scenario (`mcp.authorization.mcp.feature`)
covers the new write tools through `WRITE_SAMPLES`; its log check accepts any named subject.

## R10. Replacing the generic next-step hint (T008, QA finding 2)

**Decision**: `withNextStep(error, nextStep)` in `src/features/mcp/mcp.errors.ts` (exported from the index) marks a
thrown `AppError` with its own next-step sentence, stored under a private symbol; `mapThrown` passes it to
`toolError`, which uses it instead of the code's hint (`null`: no sentence is appended). The code, details and the
REST behaviour are unchanged. `languages_create` uses it for the "created as a draft, seeding failed" CONFLICT, whose
whole message is now: `Language "<code>" was created as a draft, but seeding it from the template failed: <reason>.
Call languages_seed_from_template with this code to finish seeding (it skips what is already there); do not call
languages_create again.`

**Rationale**: the generic CONFLICT hint ("resolve the conflict, then call the tool again") sent the model back to
`languages_create`, which then answers "already exists". The mechanism is generic (the registry still imports no
feature) so any tool whose cure is not "call me again" can use it.

**Alternatives**: a `nextStep` field on `AppError` in `src/shared/http/errors.ts` (puts an MCP concern on every HTTP
error); a new `ToolError` thrown from handlers (a second error path besides `AppError`).

## R11. NOT_FOUND before FORBIDDEN for a blocked target (T009, QA finding 3)

**Decision**: the builder takes an optional `assertExists(id)` port. When the target is blocked it is awaited before
the FORBIDDEN, so an unknown record answers NOT_FOUND (the domain's own error) and the service is never called. It is
not called for an allowed move: the service's own read already answers NOT_FOUND there, so no extra read is paid.

**Trade-off**: the ordering needs a read, and the builder only knows the service call. A domain that does not pass
`assertExists` keeps FORBIDDEN first: an unknown id moved to a blocked target answers FORBIDDEN. That leaks nothing
(the refusal names only the target state) and is covered by a scenario. Languages blocks no target, so it passes none;
the review tools should pass one (e.g. `({ reviewId }) => reviews.get(reviewId).then(() => undefined)`).
