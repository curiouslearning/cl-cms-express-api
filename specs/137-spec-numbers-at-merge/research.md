# Research: version numbers and test counts set at merge

## R1. Who stamps, and when

- **Decision**: the agent, in the branch's last commit, after merging `develop` into it (`npm run specs:stamp`).
- **Rationale**: the issue recommends it; CI has no write access to branches; a commit on `develop` after each merge
  would break "merge commits only".
- **Alternatives**: a CI job committing to `develop` after the merge (rejected: write token, extra commits).

## R2. Where counts are checked

- **Decision**: `npm run specs:check` in CI's `gates` job (and by the agent before pushing), skipped while a TESTSPEC
  fragment is pending. The script's own scenarios, a wrong count among them, run in `npm test`.
- **Rationale**: a Jest test of the repository's own counts would fail at every task commit that adds a feature file
  until the branch's last commit, breaking Principle VIII; writing counts mid-branch would bring the conflicts back.
- **Alternatives**: a Jest scenario on the real tree (rejected, above).

## R3. Fragment format

- **Decision**: `docs/specs/changes/<issue>-<prd|devspec|uispec|testspec>.md`; lines `- <author> — <sentence>`; no
  date. Blank lines ignored; anything else refused.
- **Rationale**: one file per document per branch never conflicts; the date is the merge date.

## R4. Next version and Status note

- **Decision**: minor + 1 (`v0.9` → `v0.10`); note `Git Issue #n` / `Git Issues #a, #b`; date = `--date` or today.
- **Rationale**: matches the existing `v0.NN` numbering; the constitution keeps the Status line to a version and one
  short note.

## R5. Trace targets

- **Decision**: rewrite `<DOC> vX.Y` in every document's `**Trace targets:**` line for the configured documents, after
  the bumps; other text in the line (for example `(R-01…R-53)`) is kept.

## R6. Hand edits

- **Decision**: with `--base <ref>`, for each document with fragments, compare its Status line's version and its
  change-log section with `git show <ref>:<path>`; differ → fail. CI fetches the base branch (`git fetch --depth=1
  origin "$BASE_REF"`; public repository, no credentials).

## R7. Step-file runs

- **Decision**: the configuration gives the `npm test` and `test:db` selections as regular expressions over the
  repository path, mirroring `jest.config.ts` and `jest.db.config.ts` (a comment says to keep them in step).
- **Alternatives**: spawning `jest --listTests` (rejected: slow in scenarios, ties the engine to Jest; the web repo
  differs).

## R8. Portability to the web repository

- **Decision**: `scripts/spec-docs.ts` and `scripts/specs.ts` are copied unchanged; `scripts/spec-docs.config.ts` lists
  the web's documents and count rows (its tests are `*.test.ts(x)`, no `.feature` files), and the web TESTSPEC gets a
  table with those rows.
