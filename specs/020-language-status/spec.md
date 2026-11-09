# Feature Specification: Language status (draft / active / retired), script, direction and template seeding

**Feature Branch**: `020-language-status`

**Created**: 2026-11-09

**Status**: Draft

**Jira**: [CLT-122](https://curiouslearning.atlassian.net/browse/CLT-122)

**Input**: CLT-122 "[CMS] F1 · Language registry: add "retired" state" (epic CLT-152). The settled API contract and every
product decision are in [contracts/language-status-contract.md](contracts/language-status-contract.md); they are inputs,
not open questions. The frontend part of that contract is out of scope here (it belongs to `cl-cms-react-app`).

## Overview

A language today is either present or deleted. Deleting a language that has content is refused, so an editor has no way
to take a language out of use. This feature gives every language a **status**: `draft` ("In setup"), `active` and
`retired`. Retiring hides a language from pickers and from new language manifests without touching its content,
manifests or published output, and a retired language can be reactivated. The status moves along a fixed set of allowed
transitions, enforced by a **reusable state machine** that is not language-specific, so other models can adopt it later.
A language also gains a **script** and a **direction**, shows **completeness counts** from the language library, and a
draft language can be **seeded from the English template** in one idempotent call.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Move a language through its life cycle (Priority: P1)

An editor activates a language that is in setup, moves it back to setup, retires it when it is no longer used, and
reactivates it later. A move that is not allowed is refused with a clear message, and the language says which moves are
open to it.

**Why this priority**: it is the ticket's purpose; every other story supports it.

**Independent Test**: create a language (it is `draft`), activate it, retire it, reactivate it; try `retired -> draft`
and `active -> active` and see 409; `allowedTransitions` matches the table at every step.

**Acceptance Scenarios**:

1. **Given** a new language, **When** it is created, **Then** its status is `draft` and `allowedTransitions` is `["active","retired"]`.
2. **Given** an `active` language, **When** an editor posts status `retired`, **Then** it is `retired` and its transitions are `["active"]`.
3. **Given** a `retired` language, **When** an editor posts `draft`, **Then** the answer is 409 `Cannot change language "<code>" from retired to draft` and nothing changes.
4. **Given** any language, **When** the posted status equals its current one, **Then** the answer is 409.
5. **Given** a viewer (not an editor), **When** they post a status, **Then** the answer is 403.
6. **Given** an unknown code, **When** a status is posted, **Then** 404; **given** an unknown status value or a bad body, **Then** 400.

### User Story 2 - Retired languages leave the editorial surfaces only (Priority: P1)

Pickers can ask only for languages in use, and new language manifests refuse a retired language, while everything that
already exists keeps working.

**Independent Test**: list with `?status=draft,active` (retired absent) and without a filter (all present); create a
language manifest for a retired language (409); existing manifests, content and published output are unchanged.

**Acceptance Scenarios**:

1. **Given** languages in all three states, **When** the list is requested with `status=draft,active`, **Then** only those are returned; with no filter, all are; with an unknown value, 400.
2. **Given** a retired language, **When** a language manifest is created for it, or an existing manifest's `langCode` is changed to it, **Then** 409 `Language "<code>" is retired`.
3. **Given** a retired language with an existing manifest, **When** that manifest is edited without changing its `langCode`, **Then** it works as before.
4. **Given** a retired language, **When** words, graphemes or library assets are written for it, **Then** the writes are not blocked (explicitly out of scope).
5. **Given** a language with content, **When** it is deleted, **Then** 409 with a message ending `; retire it instead`; a language without content is still hard-deleted.

### User Story 3 - Script, direction and completeness at a glance (Priority: P2)

Each language carries a script (`Latin`, `Bengali`, `Arabic`) and a direction (`ltr`, `rtl`), editable on create and
update, and every language shows how many graphemes, phonemes, words and sentences its library holds.

**Independent Test**: create with `script: Arabic, direction: rtl`; read it back; add words and sentences; the counts on
the list and on the single read match the live library rows, and the list is served by one grouped count.

**Acceptance Scenarios**:

1. **Given** a create without script or direction, **Then** they are `Latin` and `ltr`; a script outside the three, or a direction outside `ltr`/`rtl`, is 400.
2. **Given** existing languages, **When** the migration has run, **Then** they are `active`, `Latin`, `ltr`.
3. **Given** `status` in a create or patch body, **Then** 400 (status changes only through the status endpoint).
4. **Given** a retired library asset, **Then** it is not counted.

### User Story 4 - Seed a new language from the English template (Priority: P2)

An editor starting a language copies English's words and sentences into it as a starting list to translate.

**Independent Test**: seed a draft language; the words and sentences exist with the copied text; seed again and get zeros.

**Acceptance Scenarios**:

1. **Given** a `draft` language and English with live words and sentences, **When** seeding, **Then** each English word becomes a word with `text` and `gloss` equal to the English text, the English tags plus `template`, no segments, no audio; each sentence becomes a sentence with `text` and `gloss` equal to the English text, no audio; the answer is `{ "words": n, "sentences": m }` (created counts).
2. **Given** texts already present in the target, **Then** they are skipped, so a second call creates nothing and still answers 200.
3. **Given** a language that is not `draft`, **Then** 409 `Language "<code>" is not in setup`; unknown code, 404.
4. **Given** no `en` language, or the target is `en`, **Then** nothing is copied and the answer is 200 `{ "words": 0, "sentences": 0 }`.
5. Graphemes, phonemes and syllables are never copied.

### User Story 5 - The frontend reads the state configuration (Priority: P2)

The frontend learns labels, which states a picker offers, and the confirmation text of each move from one endpoint, so
none is hardcoded.

**Acceptance Scenarios**:

1. **Given** any signed-in role, **When** `GET /api/languages/_states` is requested, **Then** 200 with `initial: draft`, the three states with labels `In setup`, `Active`, `Retired` and `pickable` true, true, false, and the five transitions with labels and, for the two retire moves, the confirm text.
2. **Given** a stale 409, **Then** its body is `{ error: { code: "INVALID_TRANSITION", message, details: { from, to, allowed } } }` with `allowed` equal to the allowed targets of `from`.
3. **Given** `_states` as a path segment, **Then** it is never read as a language code.

### Edge Cases

- Two editors change the same language's status at once: the second sees the new status as its "from" and is refused (409) if the move is no longer allowed; never a silent overwrite.
- Seeding retried after a partial failure completes the remainder (idempotent by text).
- An English word that already has the maximum number of tags, or already has the tag `template`: the tag list stays valid (see research.md D6).
- Languages that predate the migration read as `active`, `Latin`, `ltr` even while the previous API image still runs.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A language has a status of `draft`, `active` or `retired`, stored as one column. New languages are `draft`; existing rows become `active`.
- **FR-002**: The only allowed status moves are draft→active, active→draft, draft→retired, active→retired, retired→active. Everything else, including a move to the same status and retired→draft, is refused with 409 `INVALID_TRANSITION`, message `Cannot change language "<code>" from <from> to <to>`.
- **FR-003**: The rules live in a reusable state machine that has no knowledge of languages: it lists states, answers whether a move is allowed, lists the allowed targets, asserts a move and offers a validation schema for its states; a column helper stores a machine's state. Per-state (`label`, `pickable`) and per-transition (`label`, optional `confirm`) metadata is optional, and `describe()` returns it in one shape. A router helper mounts `GET /_states` for any model in one line. Languages is its first user; the machine is covered by its own tests.
- **FR-003a** (Addendum A1): a move that is not allowed throws `InvalidTransitionError`, a 409 with code `INVALID_TRANSITION`, the message `Cannot change <subject> from <from> to <to>` and `details { from, to, allowed }`; a state value the machine does not know is a 400 `VALIDATION_ERROR`, never a 409. The response uses the project's standard error body.
- **FR-003b** (Addendum A2): `GET /api/languages/_states` (any signed-in role, registered before `/:code`) returns `{ initial, states[{ value, label, pickable }], transitions[{ from, to, label, confirm? }] }` exactly as in the contract addendum; `allowedTransitions` on the Language stays.
- **FR-004**: Every Language the API returns has `status`, `allowedTransitions` (computed from the machine), `script`, `direction` and `counts { graphemes, phonemes, words, sentences }`; existing fields are unchanged.
- **FR-005**: `GET /api/languages` accepts an optional comma-separated `status` filter; unknown values are 400; no filter returns all.
- **FR-006**: `POST /api/languages` accepts optional `script` and `direction`, creates the language as `draft`, and rejects `status` and any other unknown key (400). `PATCH /api/languages/:code` accepts `script` and `direction` and rejects `status` (400).
- **FR-007**: `POST /api/languages/:code/status` (editors only) applies the machine: 200 with the updated Language, 404, 400, 409 as in the contract.
- **FR-008**: `POST /api/languages/:code/seed-from-template` (editors only) seeds a `draft` language from `en` as in User Story 4 and the contract; 404, 409 as specified.
- **FR-009**: Creating a language manifest, or changing a manifest's `langCode`, to a retired language is 409 `Language "<code>" is retired`; nothing else about manifests, content or published output changes.
- **FR-010**: `DELETE /api/languages/:code` keeps its behaviour; every in-use 409 message ends with `; retire it instead`.
- **FR-011**: `counts` come from the live rows of the language library registry (`retired_at` empty), grouped by asset type; the list endpoint uses one grouped query, not one per language.
- **FR-012**: The schema change is one expand-only migration (defaults `'active'`, `'Latin'`, `'ltr'`) with its down file; the previous API image keeps working on the migrated schema.
- **FR-013**: `docs/openapi.yaml` documents every new or changed operation and field; the contract test passes.

### Out of Scope

"UI strings" counts (needs CLT-124); "Native reviewed %" (no data source); blocking writes into a retired language's words, graphemes or library; copying graphemes, phonemes or syllables; all frontend behaviour in the contract's last section (routed to `cl-cms-react-app`).

### Key Entities

- **Language**: code, names, description, plus `status`, `script`, `direction`; `allowedTransitions` and `counts` are derived.
- **State machine**: a named set of states and allowed moves, independent of any model.
- **Library registry row**: the existing per-asset row whose live rows are counted.

## Success Criteria *(mandatory)*

- **SC-001**: Every pair of statuses is exercised: the five allowed moves succeed and the other four are refused with the stated message.
- **SC-002**: A language with content can be taken out of every picker-facing list in one call and brought back in one call, with no change to its content, manifests or published output.
- **SC-003**: The language list answers with the same number of registry queries (one) however many languages exist.
- **SC-004**: Seeding a language twice creates the English template exactly once.
- **SC-005**: The state machine module passes its tests with no language code present, and a second model could adopt it by defining only its states, moves and metadata, and mounting its router in one line.

## Assumptions

- Language `en` is the English template; its code is a constant of the seeding port in `src/app.ts` wiring.
- A language's `direction` is informational for editing UIs; the API does not otherwise act on it.
- Pickers hide retired languages by asking for `status=draft,active`; the API never hides them by default.
