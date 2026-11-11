# Feature Specification: Languages MCP tools

**Feature Branch**: `022-languages-mcp-tools`

**Created**: 2026-11-11

**Status**: Draft

**Jira**: [CLT-156](https://curiouslearning.atlassian.net/browse/CLT-156)

**Input**: CLT-156 "[CMS] F22 · Languages MCP tools (CRUD, status transitions, seed from template)", epic CLT-154.
Builds on spec 021 (CLT-155: MCP server core, registry, `ToolModule` per feature, `docs/mcp-tools.md` catalogue and
contract test) and spec 020 (CLT-122: language status machine, completeness counts, seeding from the English template).
The REST behaviour exists in `languages.service` (`list(statuses)`, `get`, `create`, `update`, `changeStatus`,
`seedFromTemplate`, `remove`); this feature reuses it and adds no business rule of its own.

## Overview

An AI client (Claude over MCP) must manage languages the way an editor does on the Languages page: list and read them
with their completeness counts, create one, edit it, move it through its status machine (In setup = `draft`, Active,
Retired), seed it from the English template, and delete one that is empty. The tools follow the spec 021 conventions:
one feature-owned `ToolModule` (`languagesTools`), `<domain>_<verb>` snake_case names, handlers that call only the
service layer, and write tools hidden from tokens that may not call them.

Two reusable pieces come with it:

- **A status-change tool builder** in `src/shared/state-machine/` that turns any state machine into a
  `<domain>_change_status` tool: the allowed status values, the description (moves, their labels and confirmation
  text) and the refusal text all come from the machine. It takes the record's id input as a parameter (not a hard-coded
  `code`) and can refuse some target states to AI callers. Languages is its first user; the planned review tools are
  the next.
- **A generic subject in the MCP write log**: today the `mcp tool write` line carries asset ids and a snapshot id
  only. A handler can now record other subjects (a language code now; manifest ids in CLT-157), and the single write
  line carries them, e.g. `languageCode`.

## Clarifications

### Session 2026-11-11

Decided in the ticket brief (no open questions were raised to the user):

- Q: Which status changes may an AI client make? → A: every move of the language machine, retire and `retired →
  active` included. Retire is reversible, so `languages_change_status` is not destructive.
- Q: May `languages_create` take a `status`? → A: No; a language is always created as `draft`, and an input with
  `status` is refused.
- Q: Does `languages_create` seed by default? → A: No; `seedFromTemplate` is optional and defaults to `false`.
- Q: Deleting a language in use? → A: keep the existing CONFLICT whose message says to retire it instead; the service is
  not changed to a REFERENCED error.
- Q: How does the write log name the language? → A: a generic extension of the registry's touched subjects (not a
  languages special case); the write line gets `languageCode`. It is the operational log, not the CLT-145 audit log.
- Q: When `languages_create` creates the language but the seed step then fails with a known error, what does the
  caller see? → A: a CONFLICT whose message says the language was created as a draft and that
  `languages_seed_from_template` retries the seeding (seeding is idempotent). An unexpected failure stays INTERNAL.
  (Agent decision, see research R6: the create must never be silently lost or retried into a duplicate error.)
- Q: When is the language code recorded for the write log? → A: before the service call, so a refused attempt (a
  refused transition, an in-use delete) is still attributable to its language; `ok` says whether it worked. (Agent
  decision, research R5.)

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An AI client reads languages (Priority: P1)

Any token (`upload` or `edit`) lists languages, optionally only some statuses, and reads one language by code, with
its status, the moves it allows, script, direction and completeness counts.

**Why this priority**: every other tool needs a language code, and choosing where to write starts here.

**Independent Test**: call `languages_list` and `languages_get` with an `upload` token; the results equal
`GET /api/languages` and `GET /api/languages/:code`.

**Acceptance Scenarios**:

1. **When** `languages_list` is called with `{}`, **Then** `languages` equals `GET /api/languages`.
2. **When** it is called with `{ "status": ["draft", "active"] }`, **Then** it equals
   `GET /api/languages?status=draft,active` (no retired language).
3. **When** it is called with an unknown status or an empty `status` list, **Then** the answer is VALIDATION.
4. **When** the tools are listed, **Then** the `languages_list` description tells the model to pass
   `status: ["draft", "active"]` when choosing a language to write into, and its `status` field is described as
   draft / active / retired.
5. **When** `languages_get` is called with `{ "code": "es" }`, **Then** the result equals `GET /api/languages/es`;
   with an unknown code, NOT_FOUND.

---

### User Story 2 - An AI client creates and edits a language (Priority: P1)

An `edit` token creates a language (always as `draft`), optionally seeding it from the English template in the same
call, and edits its names, description, script and direction.

**Why this priority**: adding a language is the first step of every new deployment.

**Independent Test**: create `de` with `seedFromTemplate: true` after adding two English words and one English
sentence; the result shows the draft language and `{ words: 2, sentences: 1 }`, and its counts match.

**Acceptance Scenarios**:

1. **When** `languages_create` is called with `code`, `displayName` and no `seedFromTemplate`, **Then** the language
   exists as `draft` (Latin, ltr unless given) and the result carries it with `seeded: null`.
2. **Given** English has 2 words and 1 sentence, **When** `languages_create` is called with `seedFromTemplate: true`,
   **Then** the result carries `seeded: { words: 2, sentences: 1 }` and the language's counts show 2 words and 1
   sentence.
3. **When** the input carries `status`, **Then** the answer is VALIDATION and no language is created.
4. **When** the code already exists, **Then** the answer is CONFLICT.
5. **When** the tools are listed, **Then** the `languages_create` description warns that the code cannot be changed later.
6. **When** `languages_update` is called with `{ code, displayName, script, direction }`, **Then** the result is the
   updated language; with `status` or an unknown key, VALIDATION; with an unknown code, NOT_FOUND.
7. **Given** creating the language succeeds but the seed step fails with a known error, **Then** the answer is
   CONFLICT saying the language was created as a draft and naming `languages_seed_from_template` to retry.

---

### User Story 3 - An AI client moves a language through its status machine (Priority: P1)

An `edit` token makes every move the language machine allows: draft → active, active → draft, draft → retired,
active → retired, retired → active. A move the machine refuses is a tool error that names the allowed moves.

**Why this priority**: activating a finished language and retiring an obsolete one are the editor's main decisions.

**Independent Test**: create a draft language and walk it through all five moves; then try retired → draft.

**Acceptance Scenarios**:

1. **Given** a draft language, **When** `languages_change_status` moves it through draft → active → draft → retired →
   active → retired, **Then** each call succeeds and returns the language with its new `status` and
   `allowedTransitions`.
2. **Given** a retired language, **When** it is moved to `draft`, **Then** the answer is CONFLICT, the message names
   the allowed move (`active`, "Reactivate"), and `details` is `{ from: "retired", to: "draft", allowed: ["active"] }`.
3. **When** the tools are listed, **Then** the `languages_change_status` input `status` is the machine's states, and
   its description lists each allowed move with its label, carries the retire confirmation text, and says that
   retiring hides the language from pickers and new manifests while its content, existing manifests and published
   output are untouched, and that it is reversible.
4. **Then** `languages_change_status` is not annotated destructive.
5. **When** it is called with an unknown status, **Then** VALIDATION; with an unknown code, NOT_FOUND.

---

### User Story 4 - An AI client seeds and deletes languages (Priority: P2)

An `edit` token seeds a draft language from the English template (idempotent) and deletes a language that has no
content; a language in use cannot be deleted and the error says to retire it.

**Acceptance Scenarios**:

1. **Given** a draft language and English words, **When** `languages_seed_from_template` is called twice, **Then** the
   first returns the counts created and the second `{ words: 0, sentences: 0 }`.
2. **Given** an active language, **When** it is seeded, **Then** the answer is CONFLICT ("is not in setup").
3. **Given** `haitian-creole` has no content, **When** `languages_delete` is called, **Then** the result is
   `{ deleted: true, code }` and `languages_get` then answers NOT_FOUND.
4. **Given** `en` has content, **When** `languages_delete` is called, **Then** the answer is CONFLICT and the message
   contains "retire it instead".
5. **Then** `languages_delete` is annotated destructive and `languages_seed_from_template` idempotent.

---

### User Story 5 - Permissions and the write log (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an `upload` token, **When** it lists tools, **Then** it sees `languages_list` and `languages_get` and none of
   the five write tools; calling one is FORBIDDEN (the registry re-checks the role on every call).
2. **Given** an `edit` token of a contributor, **Then** the same as an `upload` token.
3. **When** any languages write tool is called, **Then** exactly one `mcp tool write` line is logged with the tool
   name, the token id, `languageCode` and `ok`, and never the input, an email or a token.
4. **Given** a registry tool records a subject other than asset ids (for example `languageCode`), **Then** the write
   line carries it next to `assetIds`; a library tool's line is unchanged (`assetIds`, and `snapshotId` for a
   snapshot).

---

### User Story 6 - The status-change tool builder is reusable (Priority: P2)

A developer builds `<domain>_change_status` for another machine (the planned review tools) without writing its
enum, description or refusal text by hand.

**Acceptance Scenarios**:

1. **Given** a second, dummy machine whose id input is `reviewId` (not `code`), **When** its tool is built and called,
   **Then** its name is `<domain>_change_status`, its input takes `reviewId` and `status` from that machine's states,
   and its description lists that machine's moves and labels.
2. **Given** that builder is told to refuse the target `published` for AI, **When** a call asks for `published`,
   **Then** the answer is FORBIDDEN with the configured reason, the service is not called, and the description says
   which targets are refused.
3. **When** the dummy service refuses a move, **Then** the answer is CONFLICT naming the allowed moves of that machine.
4. **When** a machine state is final (no moves), **Then** the refusal says so.

### Edge Cases

- `languages_list` with `status: []` is VALIDATION (as `?status=` is a 400 on REST).
- `languages_update` with `{ code }` only changes nothing and answers the language (as REST `PATCH` with `{}`).
- A language changed by someone else between read and write: the service retries its compare-and-set and answers
  CONFLICT if the move is no longer allowed (existing behaviour).
- Codes are normalised as on REST (trimmed, lower case) before use.
- Out of scope: publishing; blocking writes into retired languages; UI strings / native-reviewed counts; frontend.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The languages tool module MUST be registered from `buildCms`; its handlers MUST call only the languages
  service; its input schemas MUST reuse `languages.validation.ts` (`languageCodeSchema`, `createLanguageSchema`,
  `updateLanguageSchema`, the machine's status schema).
- **FR-002**: `languages_list` (`read`) MUST accept an optional non-empty `status` list of machine states and return
  what `GET /api/languages[?status=…]` returns; its description MUST advise `status: ["draft", "active"]` when picking
  a language to write into, and its `status` output field MUST be described as draft / active / retired.
- **FR-003**: `languages_get` (`read`) MUST return what `GET /api/languages/:code` returns.
- **FR-004**: `languages_create` (`edit`) MUST create a `draft` language, refuse a `status` input, accept
  `seedFromTemplate` (default `false`) and, when true, seed right after creating and return both the language (with
  its counts after seeding) and the seed counts; its description MUST warn the code cannot be changed later.
- **FR-005**: `languages_update` (`edit`) MUST change only names, description, script and direction; never code or status.
- **FR-006**: `languages_change_status` (`edit`, not destructive) MUST be built with the shared status-change tool
  builder; every machine move is allowed for AI; a refused move MUST be a CONFLICT whose message names the allowed
  moves and whose `details` are `{ from, to, allowed }`; its description MUST say what retiring does.
- **FR-007**: `languages_seed_from_template` (`edit`, idempotent) MUST seed a draft language and return `{ words, sentences }`.
- **FR-008**: `languages_delete` (`edit`, destructive) MUST hard-delete an empty language and return `{ deleted: true,
  code }`; a language in use MUST answer the existing CONFLICT whose message says to retire it instead.
- **FR-009**: The status-change tool builder (in `src/shared/state-machine/`) MUST derive the `status` enum, the
  description (moves, labels, confirmation texts, unpickable states) and the refusal text from the machine; take a
  pluggable id input schema; optionally refuse target states for AI with a FORBIDDEN error and a reason, without
  calling the service; and optionally record the subject for the write log.
- **FR-010**: The registry's write log MUST accept subjects of any kind named `<x>Id` or `<x>Code` (not `tokenId`)
  recorded by a handler, and log them on the single `mcp tool write` line (one value as a string, several as a list);
  library tools' lines MUST stay as they are; the line MUST never carry input, email or token.
- **FR-011**: Every languages write tool MUST record its language code for the write log.
- **FR-012**: `docs/mcp-tools.md` MUST list every new tool with its `Requires` and `Annotations`, and the contract test
  (tool ⇔ catalogue ⇔ `@tool:` scenario) MUST pass.
- **FR-013**: Every tool MUST have Gherkin scenarios that run on the mocks (`npm test`) and on Postgres
  (`npm run test:db`): create + seed, every allowed move and one refused move, delete in use vs empty.

### Key Entities

- **Language** (existing, spec 020): code (immutable), names, description, status (`draft` | `active` | `retired`),
  allowed transitions, script, direction, completeness counts, game counts.
- **Write log line** (existing, extended): tool, token id, asset ids, named subjects (`snapshotId`, `languageCode`, …), ok.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An AI client can take a language from creation (seeded) through activation to retirement and back
  using only MCP tools, with 0 REST calls.
- **SC-002**: 100% of the language machine's 5 moves succeed through `languages_change_status`, and a refused move
  tells the caller every allowed alternative in the same answer.
- **SC-003**: Tokens without edit rights see 0 languages write tools.
- **SC-004**: Every languages write call produces exactly 1 operational log line naming the tool, token and language.
- **SC-005**: A second state machine gets a working status-change tool by configuration only (no hand-written enum,
  description or refusal text).
- **SC-006**: Typecheck, lint, coverage (≥ 80 %) and the Postgres suite pass at every task commit.

## Assumptions

- Tool outputs mirror REST: `languages_get`, `languages_update` and `languages_change_status` return the `Language`
  object; `languages_create` returns `{ language, seeded }`; `languages_delete` returns `{ deleted: true, code }`.
- A blocked target is answered FORBIDDEN (the caller is not permitted that move; the CMS user may make it), not
  CONFLICT.
- No migration, no REST or `openapi.yaml` change; no frontend change.
