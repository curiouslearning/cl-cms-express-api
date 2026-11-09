# Tasks: Language status

**Jira**: [CLT-122](https://curiouslearning.atlassian.net/browse/CLT-122)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[contracts/language-status-contract.md](contracts/language-status-contract.md)

One commit per task (constitution VIII), subject `<type>(languages): <TaskID> <summary>`, body `Spec:
specs/020-language-status/tasks.md#<TaskID>` and the trailer `Refs: CLT-122`. Scope in the subject is the feature the task
mostly touches (`state-machine`, `languages`, `library`, `phonics`, `manifests`). `npm run typecheck`, `npm run lint`,
`npm run test:coverage` (>= 80 %), `npm run test:db` and `npm run build` pass before each commit (run in Docker, see
CLAUDE.md; "not run" is never reported as passing). Scenarios are written first and seen to fail (Red) inside each task.
The migration is generated with `npm run db:generate -- --name language-status` and ships with `drizzle/down/0021_language-status.sql`
in the same commit (T002). `docs/openapi.yaml` is updated in the task that adds or changes an operation or a resource field
(the contract test enforces it). Each task is green on its own, so any one can be reverted newest-first.

## Phase 1: Foundation

- [X] T001 [US1] Reusable state machine, typed error, metadata, `describe()`, router and `statusColumn` (no migration; FR-003, FR-003a, FR-003b, SC-005).
  - **Red first**: `src/shared/state-machine/__tests__/state-machine.feature` with an invented non-language machine (for
    example `order`: placed, shipped, cancelled): `can` true/false per pair, `next` lists allowed targets in declared order,
    `assertTransition` passes for an allowed move and throws `InvalidTransitionError` (409, code `INVALID_TRANSITION`, message
    `Cannot change order "A1" from shipped to placed`, `details { from, to, allowed }`) otherwise, same-state refused unless declared,
    an unknown state throws a `ZodError` (400 through the error handler, never 409),
    metadata: `describe()` returns `{ initial, states[{ value, label, pickable }], transitions[{ from, to, label, confirm? }] }` with
    the given labels and, when none are given, label = value and pickable true; `stateMachineRouter` answers `GET /_states` with that
    description (supertest on a bare Express app, with the error handler), `schema` accepts the states and rejects others, definition errors
    (a state without transitions, a target that is not a state, duplicate or empty states) throw. A column scenario: `statusColumn`
    yields a not-null varchar(32) with the given default (inspected through Drizzle's column config).
  - **Add**: `src/shared/state-machine/{index,state-machine,state-machine.error,state-machine.router,state-machine.column}.ts`. No import of any feature.

- [X] T002 [US3] Language columns `status`, `script`, `direction` (migration 0021, FR-001, FR-012).
  - **Red first**: `languages.repository.feature` (mock and Postgres): inserted rows keep status, script and direction;
    fixtures read `active`/`Latin`/`ltr`; `update` patches `script` and `direction`; `setStatus(code, expected, next)` returns the row, `'stale'`
    when the stored status differs from `expected`, `undefined` for an unknown code, and two racing calls from the same `expected`
    let exactly one win. `test:db` round-trips the migration (up, down, up) and a scenario inserts a row without the three
    columns (the previous image) and reads the defaults.
  - **Add**: `languages.status.ts` (the machine and constants, D2), schema columns (`statusColumn`), generated
    `0021_language-status.sql` + down with the three guards, `LanguageRecord`/`LanguagePatch`, `setStatus` in the interface, mock and Postgres, fixtures.
    The Language resource and routes are unchanged in this task (the new columns are stored, not yet exposed).

## Phase 2: Language resource (US1, US2, US3)

- [X] T003 [US3] Resource fields, create as draft, script and direction, status list filter, `GET /_states` (FR-004 part, FR-005, FR-006, FR-001, FR-003b).
  - **Red first**: `languages.api.feature` and `languages.service.feature`: every Language read has `status`,
    `allowedTransitions` (from `next()`), `script`, `direction`; create answers `draft`, `Latin`, `ltr` by default and
    stores given `script`/`direction`; a `status` key in create or patch is 400, as is any unknown key on create, a script
    outside `Latin|Bengali|Arabic` and a direction outside `ltr|rtl`; patch changes script and direction; `GET ?status=draft,active`
    filters, no filter returns all, `?status=bogus` or an empty element is 400; existing exact-shape scenarios gain the new fields;
    `GET /api/languages/_states` is 200 for every role with exactly the contract addendum's JSON (labels, `pickable`, five
    transitions, the retire confirm text) and is not read as a language code (`GET /api/languages/_states` is never 404 "Language not found").
  - **Add**: `languages.types.ts`, `languages.validation.ts` (strict create, enums from `languages.status.ts`, status-list query schema),
    service `toLanguage`, route query parsing, `languageStatus` metadata (labels, pickable, initial `draft`, confirm text), `router.get(STATES_PATH, stateMachineHandler(languageStatus))` registered before `/:code` (the shared module exports the handler and `stateMachineRouter`; the contract test sees only a router's own routes), openapi `/api/languages/_states` (`operationId`, signed-in, no `x-roles`) and its schemas, `docs/openapi.yaml` (Language fields, `status` query on the list, create/patch bodies).

- [X] T004 [US3] Library registry live counts, one grouped query (FR-011, D4).
  - **Red first**: `library.repository.feature` (mock and Postgres): `countLive()` groups live registry rows by language and
    asset type; retired rows are not counted; `countLive(['a'])` limits to the codes given; a language with no rows is absent.
    The Postgres implementation is one `GROUP BY` statement by construction; the service scenario of T005 asserts one port call per list.
  - **Add**: `LibraryRepository.countLive`, mock registry and Postgres implementations, `libraryModule(...).liveCounts(codes?)`
    returning `Map<code, { graphemes, phonemes, words, sentences }>` (syllables are not part of the contract's counts). No migration.

- [X] T005 [US3] Counts on the Language resource, wired in `src/app.ts` (FR-004, FR-011).
  - **Red first**: `languages.service.feature` with a fake `liveCounts` port: list calls it once for all languages (call
    recorded), get and create/update/status results carry the counts, missing codes read 0, a create returns zeros;
    `languages.api.feature`: words and sentences created in a language appear in `counts` on list and get, a retired
    sentence is not counted; the architecture feature still passes.
  - **Add**: optional `liveCounts` dep in `LanguagesServiceDeps` (default zeros), `counts` in the type and `docs/openapi.yaml`,
    `src/app.ts` wiring from the library module.

- [X] T006 [US1] `POST /api/languages/:code/status` (FR-002, FR-007).
  - **Red first**: `languages.service.feature` and `languages.api.feature`: all nine ordered pairs (five 200, four 409, with
    the exact message `Cannot change language "<code>" from <from> to <to>`, code `INVALID_TRANSITION` and `details { from, to, allowed }`); the response is the updated Language with
    new `allowedTransitions`; viewer 403; unknown code 404; bad body or unknown status 400; a stale compare-and-set
    (fake repository answering `'stale'`) re-reads and answers 409 when the move is no longer allowed; `onChange` is called on success only.
  - **Add**: validation schema (`languageStatus.schema`), service `changeStatus` using `assertTransition` and `setStatus`, route
    with `requireRole(EDITOR_ROLES)`, openapi operation (`x-roles`, 400/403/404/409 with the `details { from, to, allowed }` schema).

- [X] T007 [US2] Delete keeps its behaviour, in-use messages end `; retire it instead` (FR-010, D8).
  - **Red first**: `languages.service.feature` and `languages.api.feature`: every delete 409 (content, phonics, app contents,
    library, repository in-use) ends with `; retire it instead`; a language with no content is still deleted (204); a
    retired language with content is still 409.
  - **Add**: message changes in `languages.service.ts`; update existing scenarios; openapi description of the 409.

## Phase 3: Manifests (US2)

- [X] T008 [US2] Manifests refuse a retired language (FR-009, D9).
  - **Red first**: `manifests.api.feature` and `manifests.service.feature`: creating a language manifest for a retired
    language is 409 `Language "<code>" is retired`; changing a manifest's `langCode` to a retired language is 409;
    editing an existing manifest of a retired language without changing `langCode` works; draft and active languages
    work as before; non-language manifests are unaffected; an unknown code behaves as before.
  - **Add**: manifests service reads status through the languages repository it already receives (`Pick` widened to `findByCode`), `docs/openapi.yaml` 409 description.

## Phase 4: Seeding (US4)

- [X] T009 [US4] Template ports on phonics and library, and the `SeedLanguageFromTemplate` workflow class (D5, D5a, D6).
  - **Red first**: phonics `templateWords` and library `templateSentences` service features: `list(code)` returns only live rows with
    text and tags; `create` writes a word with `text` and `gloss` = text, tags + `template`, no segments, no audio, and its registry row (visible
    to `countLive`); a sentence with `text` and `gloss` = text, no audio, with its registry row; a duplicate text is reported as skipped (not an
    error); tags already at 20 or already containing `template` still create the word with a valid list. `seed-language-from-template.feature`
    for the workflow with fake ports: steps run in the order `assertTargetInSetup`, `copyWords`, `copySentences` (call log); a target that is not
    `draft` is 409 `Language "<code>" is not in setup` and no copy step runs; an unknown target is 404; `from` equal to `to`, or a missing source language,
    runs no copy step and returns `{ words: 0, sentences: 0 }`; texts already in the target are skipped and not counted; a second run returns zeros.
  - **Add**: the two small ports exported from the feature `index.ts` files, built on the existing create rules (no direct repository writes, no trigger),
    and `src/workflows/seed-language-from-template.ts` (class with `run(from, to)` and the three named steps, each doc-commented with the models it writes).

- [X] T010 [US4] `POST /api/languages/:code/seed-from-template` (FR-008, SC-004).
  - **Red first**: `languages.service.feature` with a fake `seedFromTemplate` port and `languages.api.feature` with the real wiring:
    draft language with English words and sentences gets them (counts returned, texts, tags, gloss, no audio, no graphemes/phonemes/syllables copied);
    a second call returns zeros; texts already in the target are skipped; target not `draft` is 409 `Language "<code>" is not in setup`;
    unknown code 404; viewer 403; no `en`, or target `en`, gives 200 `{ words: 0, sentences: 0 }`; retired English
    words are not copied; the architecture feature still passes (and covers `src/workflows/`).
  - **Add**: `seedFromTemplate` dep in the service and route (the service answers 404 first, then calls the port), `src/app.ts` composition of the workflow, openapi operation.

## Phase 5: Polish

- [X] T011 [Polish] End-to-end scenario and docs.
  - **Red first**: one API scenario walks the whole life cycle (create draft, seed, activate, create manifest, retire, manifest create refused,
    list filters, counts, reactivate); CLAUDE.md is not edited (that needs the user's instruction);
    `quickstart.md` of this spec lists the calls.
  - **Add**: `specs/020-language-status/quickstart.md`, the scenario; `docs/migrations.md` gets one sentence pointing to `statusColumn` for future status columns.

## Phase 6: Review round 1

- [X] T012 [Review, data] Default-aware rollback guard (FR-012).
  - **Why**: `-- guard: column languages.status` trips on any non-null value, so rolling back 0021 needs `--allow-data-loss` even straight after deploy, before any editor changed anything.
  - **Red first**: `migrations.service.feature` (parser): `-- guard: column <t>.<c> default '<literal>'` parses to a column guard with a default; a malformed default (unquoted, unterminated) is a problem; a table guard takes no default. `rollback.db.feature`: an untouched database rolls back 0021 with exit 0 and no flag; a retired language, a changed script or a changed direction makes it exit 3 without the flag and names the column; the literal is bound as a parameter (a literal with a quote works).
  - **Add**: optional `default` on the column guard in `src/shared/db/migrations.ts` (parser) and `holdsData` in `src/shared/db/rollback.ts` (`<column> is not null and <column> is distinct from $literal`); `drizzle/down/0021_language-status.sql` uses defaults `'active'`, `'Latin'`, `'ltr'` and a corrected header; `docs/migrations.md` "Guards".

- [X] T013 [Review, backend] Harden the reusable state machine.
  - **Red first**: `state-machine.feature`: `assertTransition` validates only `to` (unknown `to` is a `ZodError`, 400); an unknown stored `from` throws `CorruptStateError` (500, code `CORRUPT_STATE`, generic message without the stored value) and is logged; `can` is false and `next` is `[]` for an unknown `from`; definitions are rejected for transition keys that are not states, targets that are not states, duplicate targets, and `stateMeta`/`transitionMeta` keys for undeclared states or transitions; `statusColumn` rejects a default that is not a state; `schema` is the concrete Zod enum. Languages: the list survives one row with an unknown stored status (it shows no moves); the status body and `?status=` query use the machine's schema.
  - **Add**: `CorruptStateError` in `state-machine.error.ts`, define-time checks, `statusColumn` check using its machine argument, `languages.validation.ts` and `LANGUAGE_STATUSES` derived from `languageStatus`, Prettier on `languages.validation.ts`.

- [X] T014 [Review, workflow] Seeding robustness.
  - **Red first**: `languages.service.feature`: `seedFromTemplate` reads the language with `findByCode` only (no counts, no content listing); `seed-language-from-template.feature`: the draft check runs before every step, so a status change after `copyWords` stops the run with the same 409 before `copySentences`; a port answering `'taken'` is a skip, any other error (including another `ConflictError`) is not swallowed; the sentences port lists only live sentences (a deleted English sentence is not copied); counts are rows this run created.
  - **Add**: service uses `repository.findByCode`; workflow re-checks `assertTargetInSetup` before each copy step and documents that a status change during a step may still let that step finish (accepted) and that counts may be lower under concurrent seeding; ports return `'created' | 'taken'` and rethrow every other error; openapi note on the counts.

- [X] T015 [Review, data] `countLive` filters the asset types in SQL.
  - **Red first**: `library.repository.feature`: a registry row of an asset type outside grapheme, phoneme, word and sentence (a syllable) is not part of `countLive(...)`'s completeness result (the repository returns only the four types), on the mock and Postgres.
  - **Add**: `inArray(asset_type, [grapheme, phoneme, word, sentence])` in the Postgres query and the same filter in the mock; `liveCounts` unchanged; no new index.

## Dependencies

T001 -> T002 (the schema uses `statusColumn`); T002 -> T003 -> T005, T006, T007; T004 -> T005; T003 -> T008 (needs the status read);
T009 independent of T002 but wired by T010 (T010 needs T003 and T009); T011 last. Migration 0021 is created once, in T002.
Parallelisable by file area: T001 | T004 | T009 can be built independently, then merged in the order above (commit order = task order).
- [X] T016 [Review, cleanup] Review round 2 cleanups.
  - **Red first**: `state-machine.feature`: the corrupt-state log line nests its fields under `fields` and never overwrites `err`, `code` or the request id; an expected 503 is logged once (the request line), not also as `request failed`; a `transitionMeta` key such as `constructor->a` is the intended definition Error. `languages.api.feature`: `?status=draft&status=active` is 400.
  - **Add**: `AppError.logFields` (typed, no duck typing), logged by the error handler only for a 5xx that sets it, nested under `fields`; the `Object.hasOwn`-safe move check for `transitionMeta`; `docs/migrations.md` note that API-created (draft) languages also trip the status guard; contract Addendum A2 note that `transitions` order is declaration order and clients look moves up by `from`+`to`.

Review round 1: T012 to T015 are independent of each other; each is one commit on top of T011.
