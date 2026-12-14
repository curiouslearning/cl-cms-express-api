# Research: Requirements rules, their missing tests, and the language asset set rule

Decisions behind the plan, each with what was considered. Read from the API at `2cc80f2` (`main` after #43; its tree is
#43's branch tip `ee13e97`, read locally) on 2026-12-10.

## R1. Activation stays as documented

- **Decision**: no change. Revision 1 activates itself when saved by an admin or imported by hand; a ZIP's version
  never does; later versions wait, even when nothing is active (`requirements.service.ts`, `activateIfFirst` and
  `importInto`).
- **Rationale**: the issue reads the ZIP case as a fault, but it is the documented rule (DEVSPEC 20.2, spec 030 FR-007,
  research R3). The older rule ("a save activates itself when nothing is active") let an admin's save made on top of a
  ZIP's unapproved list go live unseen, and anyone who can upload brings such a list in. The cost of the rule is one
  activation by an admin. `requirements.lists.feature` already tests it ("A save on top of a ZIP's version that nobody
  activated waits for an admin").
- **Alternatives**: activate any admin save while nothing is active (rejected for the reason above; it would also need
  DEVSPEC 20.2 rewritten and a new task after T002). Bernhard's decision, 2026-12-10 ("Use the defaults").

## R2. The asset set keeps the code's rule

- **Decision**: no code change (Bernhard's decision, 2026-12-10: "Use the defaults"). The set is every item a visible
  app's rules match, plus every letter and word a live content document of the language points at, whichever app it
  belongs to (`language-assets.service.ts`, `REFERENCED_TYPES` and `forList`).
- **Rationale**: four sources say this: the code, DEVSPEC 22, spec 033 FR-004, and the game developer spec served to
  game teams (`docs/game-developer-spec/game-developer-spec.md`, 8.4). The other side is two sentences of
  `docs/language-asset-sets.md` (lines 31 and 40: "used by one of the language's **published** apps", "Only apps that
  Publish actually ships count"), R-28's short wording ("the library items its published apps need"), and two found in
  the QA review: the summary of `GET /api/languages/{code}/assets` in `docs/openapi.yaml` and the opening comment of
  `src/features/language-assets/index.ts`. That document's own bullet on content (lines 37-38) already states the
  code's rule. When CLT-130 was built, content
  documents weren't linked to games at all (spec 033, Assumptions), so the code couldn't have applied "only shipped
  apps" to them.
- **Alternatives**: count only content of apps Publish ships. Since CLT-133 (`0032_app_engine_link`) a gameplay app
  can be linked to one engine, so this is now possible for linked apps; but an unlinked app's documents, and an
  engine with several books, would each need a rule of their own, and the `assets` field of the published files would
  shrink (games and the developer export read it). Rejected for this issue; it can be its own.

## R3. Syllables, phonemes and sentences

- **Decision**: nothing to add to the set; the documents say why.
- **Rationale**: a content document can point only at `grapheme`, `word` and `sound` (`REFERENCE_KINDS`,
  `src/features/apps/apps.definition.ts:20`; a schema naming another kind is refused). A sound adds its letter
  (CLT-130's rule, spec 033 clarifications). The library does ask the apps feature for syllable and sentence uses
  (`src/features/library/index.ts`, the `usages` of each text router), but no reference of those kinds can be stored,
  so the answer is always empty. Syllables, phonemes and sentences reach the set only through requirements rules.
- **Alternatives**: add them to `REFERENCED_TYPES` (rejected: it would read lists that are always empty).

## R4. The scope check on the three routes

- **Decision**: `get`, `version` and `activate` call `ensureScope` first, as `versions`, `save`, `log`, `check`,
  `dryRun` and `importFile` already do. Messages: `Unknown engine "<slug>"`, `Unknown book "<book>" for engine
  "<slug>"`.
- **Rationale**: one message per mistake on all 18 operations, as spec 030's contract says. The status stays 404, so
  `docs/openapi.yaml` (its 404s point to the shared `NotFound` response) and the web app (which reads the status) don't
  change. The MCP tool `requirements_get` adds its next step to any `NotFoundError`, so it keeps answering
  `NOT_FOUND` with the same step.
- **Alternatives**: a message naming both ("No requirements: unknown engine") (rejected: a third wording).

## R5. The repository contract

- **Decision**: `requirements.repository.feature` with a contract module taking a store factory, bound to the
  in-memory store (`.steps.ts`, `npm test`) and to Postgres (`.db.steps.ts`, `npm run test:db`), as the library's
  registry contract does.
- **Rationale**: Principle III. Today the Postgres store runs only when the MCP feature's two admin saves reach it in
  `test:db` (TESTSPEC 41 says so); nothing holds the two stores to the same answers.
- **Alternatives**: two saves at the same moment as a contract scenario (rejected: the in-memory store can't race, so
  the two can't give the same outcome; Postgres's refusal stays as it is).

## R6. The API feature

- **Decision**: `requirements.api.feature` with `requirements.api.steps.ts` (`bindApiFeature`), so it runs in
  `npm test` on the in-memory stores and in `npm run test:db` on Postgres. Scenario outlines take the two bases as
  examples; the shared HTTP steps (`test/support/api-steps.ts`) are enough, with at most a few steps added there.
- **Rationale**: all 18 operations called as a client calls them, on both stores (SC-001).
- **Alternatives**: extending `requirements.mcp.feature` (rejected: it is about the tools).

## R7. Red for tasks that only add tests

- **Decision**: T001 and T003 add tests for code that already works, so they can't fail first. Each new scenario is
  proven by breaking the code on purpose (for example, listing versions oldest first, or dropping the admin check on
  activate), seeing it fail, and undoing the break. T002 and T004 fail first for real.
- **Rationale**: Principle III's red before green, as the work brief and `TESTING-NOTES.md` (section 9) describe it.

## R8. The tool's texts

- **Decision**: the description in `mcp/language-apps.tools.ts`, the `state` field's text in
  `mcp/language-apps.tool-schemas.ts` and the entry in `docs/mcp-tools.md` say what DEVSPEC 21.2 says. A step that
  already exists (`the listed tool "…" description should include "…"`) checks the description, so it fails first.
- **Rationale**: the behaviour is tested already (`language-apps.api.feature`, "A removed app stays removed…";
  `language-apps.write.mcp.feature`, "Removed and back…"); only the words are wrong.

## R9. No data change

- **Decision**: no table, column or migration; no `data-model.md`. The migration head stays `0033_ui_texts`.

## R10. Gates and their cost

- **Decision**: the constitution's rule, as written: typecheck, lint, `test:coverage` and `test:db` pass at every task
  commit, documents included, one commit after another; no fast mode (Bernhard chose the defaults, 2026-12-10).
- **Rationale**: no exception was asked for this issue. A full API run takes about 45 minutes and grows
  (`TESTING-NOTES.md`), so eight task commits take about six hours of runs.
- **Alternatives**: #43's arrangement (Bernhard's yes for that issue only): the code commits' gates at the same time,
  each on its own throwaway Postgres, and no re-run for commits that change only documents no test reads (here T005 to
  T008; T004 changes `docs/mcp-tools.md`, which the MCP contract test reads). Used only if Bernhard asks for it.
