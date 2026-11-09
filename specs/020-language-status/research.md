# Research: Language status

Jira: [CLT-122](https://curiouslearning.atlassian.net/browse/CLT-122). The product decisions are in
[contracts/language-status-contract.md](contracts/language-status-contract.md) and are not reopened. This file records
the code-level decisions taken while planning, and the points where the contract meets the existing code.

## Decisions

- **D0 Addendum A (user, 2026-11-09).** Typed `InvalidTransitionError` and the `_states` config endpoint with metadata, `describe()` and `stateMachineRouter`: see plan.md "State machine design". An unknown state is validated by the schema (400), not by a 409.
- **D1 State machine shape.** `src/shared/state-machine/` exports `defineStateMachine<S extends string>({ states, transitions })`
  returning `{ states, can, next, assertTransition, schema }`, and `statusColumn(name, machine, defaultState)` =
  `varchar(name, { length: 32 }).$type<S>().notNull().default(defaultState)`. It imports only `zod`, `drizzle-orm/pg-core`
  and `ConflictError`. `defineStateMachine` validates at definition time that every state has an entry in `transitions`
  and every target is a declared state (programming error, thrown as `Error`). `assertTransition(from, to, subject)`
  throws `InvalidTransitionError` (a `CodedConflictError`, message `Cannot change <subject> from <from> to <to>`; see D0). Rejected: a class hierarchy or per-model
  subclasses (no benefit); a status table (the contract settles one varchar column).
- **D2 Where the status rules live.** `languages.status.ts` defines `languageStatus = defineStateMachine(...)` with exactly
  the five contract transitions, the `LanguageStatus` type and the script/direction constants (`LANGUAGE_SCRIPTS`,
  `LANGUAGE_DIRECTIONS`). The service calls `assertTransition(from, to, 'language "<code>"')` and `next(status)` for `allowedTransitions`.
- **D3 Race safety.** The repository gets `setStatus(code, expected, next)`, a compare-and-set (`UPDATE ... WHERE code = $1
  AND status = $2`), returning the row, `'stale'` when the stored status is no longer `expected`, or `undefined` for an
  unknown code. The service maps `'stale'` to a fresh re-read and `assertTransition` from the new status (a 409 if no
  longer allowed, otherwise one retry). Mock and Postgres pass one contract scenario set. Rejected: read-then-write
  without a guard (lost update).
- **D4 Counts port.** The library registry repository (`LibraryRepository`) gains `countLive(languageCodes?)`:
  `Map<languageCode, Record<AssetType, number>>` from `library_assets where retired_at is null group by language_code,
  asset_type` (mock: the same over its registry). `libraryModule` exposes `liveCounts(codes?)`; `src/app.ts` passes
  `liveCounts: (codes) => library.liveCounts(codes)` to languages as a port that returns
  `Map<code, { graphemes, phonemes, words, sentences }>`. The list uses one call for all codes; `get` and writes call it
  with one code. Missing keys read as 0.
- **D5 Seeding ports.** The workflow of D5a is wired in `src/app.ts`. Phonics exposes through
  its `index.ts` a small `templateWords` port (`list(code)` of live words with text and tags, `create(code, text, tags)`
  that calls the existing `createWord` service rule so the registry row is written in the same transaction), and library
  exposes `templateSentences` the same way over the sentences service. The port lists the target's existing texts first
  and skips them, creates the rest, and counts only created rows. A concurrent duplicate (`ConflictError`) is counted as
  skipped. Writes are one row at a time through the services: a failure midway leaves a valid partial result that a retry completes.
- **D5a Seeding is a workflow class (user's direction for this API).** No database triggers and no hidden model or
  repository side-effects: an ordered write across models lives in an explicit, self-documenting class that owns the steps and
  states what each does to each model. `SeedLanguageFromTemplate` lives in `src/workflows/seed-language-from-template.ts`
  (a cross-feature workflow belongs to neither feature; the architecture test only forbids importing a feature's internals,
  and the workflow takes only ports and types exported from feature `index.ts` files, so `src/workflows/` is allowed).
  `src/app.ts` builds it from ports and gives `languagesModule` a `seedFromTemplate(code)` port that calls `run('en', code)`.
  `run(from, to)` calls, in order: `assertTargetInSetup` (writes nothing; 404 `Language "<code>" not found`, 409
  `Language "<code>" is not in setup`), `copyWords` (writes the phonics `words` rows and, through the phonics create rule, their
  `library_assets` registry rows), `copySentences` (writes `sentences` rows and their `library_assets` rows through the library
  create rule); it returns `{ words, sentences }`. When `from` equals `to`, or `from` does not exist, `copyWords` and
  `copySentences` are not run and the result is zeros. Each step doc-comments the models it writes. The architecture feature gains
  a scenario that the workflows folder imports no feature internals (it already covers every file in the repository).
- **D6 Template tag edge.** Tags are capped at 20 and must be unique. Seeding adds `template` unless the English tags
  already contain it or already hold 20; in the full case the word is still created, without the extra tag. (Contract
  says "English tags + `template`"; this is the only way to honour the tag limit. Reported to the orchestrator.)
- **D7 Strict create/update bodies.** `createLanguageSchema` becomes `.strict()` so `status` (and any unknown key) is a 400, as the contract requires.
  Today unknown keys are silently stripped; clients that send extra keys will now see 400. `updateLanguageSchema` is already strict.
- **D8 Delete messages.** Every 409 raised by `DELETE /:code` (content, phonics, app contents, library, repository in-use) ends with `; retire it instead`. Existing scenarios asserting those messages are updated.
- **D9 Manifests.** `manifests` already receives the languages repository; its `Pick<LanguagesRepository, 'findAll'>` widens to include
  `findByCode`, and create/update refuse a retired target (409) only when the manifest is new or its `langCode` changes.
  No new port is needed. Unknown codes keep today's behaviour.
- **D10 Migration.** `0021_language-status`: three `ADD COLUMN ... NOT NULL DEFAULT` statements, expand-only (the previous
  image inserts without the columns and gets the defaults, so a row it creates is `active`, the pre-feature meaning).
  The down drops the three columns, with guards `column languages.status`, `column languages.script` and
  `column languages.direction` (the rollback tool requires a guard on every dropped column). The columns are never null, so a rollback with languages present
  needs `--allow-data-loss`; the down file says so. Existing rollback scenarios that rolled a seeded database back past 0021 now remove the
  languages first or allow data loss.

## Where the contract meets the code (reported)

1. `createLanguageSchema` is not strict today (D7): a behaviour change for clients sending unknown keys.
2. Tag limits versus `template` (D6).
3. Seeding is not one database transaction (D5): words and sentences go through their services one by one, so atomicity is per row, with retry-safety instead.
4. The `ConflictError` message for the machine is `Cannot change language "<code>" from <from> to <to>`, so the subject passed is `language "<code>"`.
5. The contract's grouped count reads the registry, so a deployed database needs `db register-library` (spec 019 T025) to have registry rows for pre-019 assets; no new work here.

## Decisions taken by the user or orchestrator after planning

- Strict create schema (unknown keys, including `status`, are 400): accepted (D7).
- Seeding tag: `template` is added unless already present or the 20-tag cap is reached; the word is still created (D6): accepted.
