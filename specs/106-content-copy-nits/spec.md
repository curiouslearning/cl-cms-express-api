# Feature Specification: Content copy review nits (follow-up to pull request #106)

**Feature Branch**: `105-content-copy-nits` (from `origin/develop` at `6dace15`)

**Created**: 2026-12-15

**Status**: Ready (clarified and analysed by the agent from the review nits, the code and the living documents; see
Clarifications)

**Input**: seven review nits on the content copy tool left after pull request #106 (merged into `develop` at
`6dace15`): the runbook's undo, the Cache-Control comparison, the order of the load's checks as documented, the
runbook's advice when the export finds another API base, `--api-base` against the target's own `PUBLIC_API_BASE`, what
the pack backfill can change after a load, and links an editor typed under the source's API base.

**Issue**: #105 in curiouslearning/cl-cms-express-api ("Content copy: fixes before it may run against production").
`specs/105-…` already exists (the merged working paper of pull request #106, not edited), so this folder takes the next
free number, 106, as the constitution's folder rule says. The branch keeps the issue's number.

**Requirements touched**: **R-50** (copy content between environments). Its wording in the PRD already covers these
changes; no new requirement id. No route, table or migration changes.

**Scope**: this repository only. The "not yet cleared to run against production" notices of `docs/content-copy.md` and
`docs/prod-cutover-runbook.md` stay.

## Overview

| Nit | Where | Kind |
|---|---|---|
| 1 | Runbook "Undo" step 4 and preconditions | documents: record that `static/packs/` and `static/icons/` were empty before the load, and make the undo depend on it |
| 2 | `copy/load.ts` `conflictOf` | behaviour: on any store whose driver is not `local`, a missing Cache-Control is "none", so a present public file without one is a conflict (exit 8) |
| 3 | DEVSPEC 33.1 "Load order of work"; `docs/content-copy.md` export refusals | documents: the order the code checks in |
| 4 | Runbook step 2 "If it fails"; preparation list | documents: more than one base is a code or data decision; a rehearsal export against test before the day |
| 5 | `copy/load.ts` `targetApiBase` (load and verify) | behaviour: `--api-base` that differs from the target's set `PUBLIC_API_BASE` is refused (exit 5), naming both |
| 6 | Runbook "What steps 5b and 6 change" | documents: the backfill can delete and re-extract copied pack files when `manifest.json` is missing |
| 7 | `copy/export.ts`, `copy/api-base.ts` | behaviour: the export prints a warning listing editor-typed `...Url` values under the source's API base; exit code unchanged |

Also: the DEVSPEC's and the TESTSPEC's "Trace targets" lines cite each other's current versions.

## Words used in this spec

- **Source**, **target**, **bundle**, **API base**, **resolved document**, **marked database**: as in specs 084 and 105.
- **Typed link**: a string value under a key ending in `Url` in a gameplay document version's authoring document
  (`app_content_versions.data`). The editor wrote it; resolving copies it unchanged into the resolved document at the
  same place, and the copy never rewrites it.
- **Under the base**: a URL is under a base when it equals the base or starts with the base followed by `/`, `?` or
  `#` (so `https://test.example.org.evil/x` is not under `https://test.example.org`).

## Clarifications

### Session 2026-12-15 (answered by the agent from the nits, the code and the living documents; no human was asked)

Each nit was checked against the code at `6dace15` first; all seven hold.

- Q: Nit 2, how is "the driver keeps Cache-Control" decided? → A: By the target store's configured driver
  (`LoadTarget.stores[store].driver`), not by whether the read returned a value: GCS returns no `cacheControl` for an
  object written without one (`gcs-object-store.ts` keeps it only when set), which looked the same as "not kept". On
  any driver but `local`, a missing value is compared as none: against the public files' expected
  `public, max-age=31536000, immutable` it is a conflict (exit 8, `(Cache-Control none, not public, ...)`); for an
  uploads file (expected none) it matches. On `local` the Cache-Control is not compared. The same rule applies to a
  file another writer put during the load.
- Q: Nit 3, the load's real order? → A: Confirmed in `copy-commands.ts` and `load.ts`: flags (2); the deployment
  marker, `--deployment` and the unmarked-but-`--deployment` question (5); the target's schema head (6/7, read before
  `loadContent` runs); the bundle's checksums and table list (1); the bundle's source deployment (5); the stores (5);
  the target's API base (5, then 2); the target's head equal to the bundle's (7); an empty target (8); file
  conflicts (8). `docs/content-copy.md`'s load table already has this order; DEVSPEC 33.1 and the comment at the top
  of `load.ts` do not, and are rewritten. The export checks the folder (2), then the head (6/7, inside its snapshot),
  then the excluded languages (2); `docs/content-copy.md` is reordered to match.
- Q: Nit 5, marked targets only? → A: Any target where both are known. The check compares two values the operator
  controls for the same target: when the target's settings name a `PUBLIC_API_BASE` (normalised by the API's own
  rule) and `--api-base` (normalised the same way) names another, the documents would be rebased to a base the
  target's API does not serve, or the settings are wrong; either way the operator must settle it. On an unmarked
  target `--api-base` already wins over the settings, so the same contradiction is just as real there. When
  `PUBLIC_API_BASE` is unset, or `--api-base` is not given, nothing changes. Exit 5 (wrong target value, like the
  source's base), message naming both values, checked before the source-base check. Load and verify alike (both use
  `targetApiBase`).
- Q: Nit 6, confirmed? → A: Yes: `content-items.backfill.ts` treats an item without `static/packs/<id>/manifest.json`
  as needing extraction; when the copied pack files are already there the extractor refuses (`PackConflictError`),
  and the backfill deletes every key the ZIP maps to and extracts again (`clean`, then `extract`). After an
  `--allow-missing` export that listed the manifest as missing, the load copies the pack files without it, so step 6
  rewrites them; if the re-extracted bytes are not the copied ones (the source's pack was half-written), step 7's
  verify shows `file content static/packs/<id>/... differs`, and `content_items` `contents DIFFER` for the filled pack
  values.
- Q: Nit 7, which values, and where does the warning go? → A: Every typed link (see Words) under the source's API base
  in the authoring documents (`data`) of the gameplay document versions the bundle keeps (excluded languages left
  out), listed as `warning: typed link under the source's API base, copied unchanged: <version> <path>: <url>`, one
  line each, in the export report (stdout) before its last line. `data` is scanned rather than `resolved` because a
  version without references has no resolved document, and every typed link in `resolved` is also in `data` at the
  same place. No base known: no warning. The exit code and the last line (`export: ...`) are unchanged. The operator
  guide says what to do: decide per link whether it should point at the target; if so, an editor changes it on the
  target after the copy (and before Publish); keep the list with the cutover record.
- Q: Nit 1, what is recorded, and where? → A: Before the apply (step 4b of the runbook, after the backup), the operator
  lists `gs://<prod content bucket>/static/packs/` and `gs://<prod content bucket>/static/icons/` and saves the
  output, which must be empty, as `content-before.txt` with the cutover record. Undo step 4 runs `rm -r` on those
  prefixes only when that record exists and is empty; otherwise it removes the bundle's `files/content/...` keys and
  the backfill's keys one by one, as step 3 does for the uploads bucket.
- Q: Nit 4, what may the operator do when two bases are listed? → A: Nothing with flags: the export checks every
  version, so URLs under two bases mean the documents were resolved under different bases; that is a code or data
  decision for the developers, not a flag change. The preparation list gains a rehearsal: run `copy-export` against
  test into a scratch folder (it only reads) before the cutover day, so this shows up early. The agent does not run it.

### Session 2026-12-15 (analyze, answered by the agent)

- Q: Do existing scenarios break under nit 2? → A: No. The load scenarios describe the memory target stores as GCS
  buckets; the only present files in them are uploads files (expected none, written with none) and the content file
  of the Cache-Control scenario (which has one). The verify and commands scenarios load into empty stores.
- Q: Do the Postgres copy scenarios need to follow? → A: Yes, to stay in step: `copy.db.feature`'s end-to-end scenario
  adds the export's typed-link warning (`acv-1 /linkUrl` of `copy-db-rows.ts`) and a verify refused for
  `--api-base` against another `PUBLIC_API_BASE`. Nit 2 needs no Postgres scenario (it is about the stores, which are
  in memory there). They run in CI's `test-db` only.
- Q: Is the PRD affected? → A: No: R-50 already says the load refuses stores and bases not meant for the target; the
  warning and the doc changes add no requirement. UISPEC unchanged.

### Session 2026-12-15 (independent review of pull request #108, answered by the agent)

Each finding was checked against the code first; all six hold. One part of F cannot be done as asked (see F).

- Q: (A) How does the runbook prove `static/packs/` and `static/icons/` were empty before `rm -r`? → A: Step 4b
  first proves access (`gcloud storage buckets describe gs://<content bucket> --format='value(name)'` must exit 0
  and print the bucket's name), then lists each prefix in its own command, stdout and stderr in separate files, and
  records each exit code, with the bucket name, the time and the exact commands. A prefix is **empty** only when its
  stdout has zero lines and its stderr is exactly gcloud's single "matched no objects" line; anything else is "not
  empty or unknown". Undo step 4 empties the prefixes whole only when the bucket named in the record is the bucket
  being emptied and both prefixes are empty by that definition; otherwise the one-by-one path. The agent cannot run
  gcloud, so the expected output is marked unconfirmed, the preparation list gains an operator task to confirm it on
  a throwaway bucket (empty prefix, non-empty prefix, missing bucket, no permission) and write the results into the
  runbook, and until then Undo uses the one-by-one path only.
- Q: (B) Which parts of an API base are normalised when two bases are compared? → A: Both are parsed with
  `new URL()` and compared as scheme, host and port as the URL standard serialises them (scheme and host lowercased,
  the scheme's default port such as `:443` dropped) plus the path with trailing slashes removed (the path stays
  case-sensitive). `http` and `https` stay different bases. This applies to the `PUBLIC_API_BASE` check and to the
  refusal of the source's base, in load and verify (both go through `targetApiBase`). The rewrite itself is not
  changed: the API's `withBase` writes the base exactly as configured, the export refuses any API-made URL that does
  not start with the recorded base byte for byte, so the load's exact prefix match finds every one, and the target's
  base is written as given (trailing slashes removed), as the target's API would write it with that
  `PUBLIC_API_BASE`.
- Q: (E) Can the warnings bury the `missing:` lines? → A: The export's last line also counts them
  (`..., <n> missing, <n> typed link warning(s)`), and the runbook's step 2 saves the whole report to a file. The scan
  uses the same comparison as B for the scheme, host and port (a typed `https://TEST.example.org/x` is warned about);
  `docs/content-copy.md` lists what it does not cover: the other scheme, keys not ending in `Url`, a link inside a
  longer text, other tables, and URLs that do not parse.
- Q: (F) "This branch's line from CI's `test-db` on the final head"? → A: A commit cannot record CI's result on
  itself. Section 42 records CI's run on the head before this review's commits (`08ea16b`: `test-db` 140 of 140
  suites, 2592 of 2592 tests), says so, and leaves the final head's result to the pull request. The documented
  check order adds: invalid settings (the store settings, then `PUBLIC_API_BASE`) fail at config loading, exit 1,
  after the marker and before the head check; and exit 1 "the bundle holds resolved URLs but no source API base"
  comes just before exit 2 for a missing target base.
- Q: Feature folder numbering? → A: Left as is: the constitution's rule for an issue whose number is taken and its
  "one issue has one folder per repository" pull in different directions here; it is a question for the user,
  named in the pull request.

### Session 2026-12-15 (second review of pull request #108, answered by the agent)

All six findings were checked against the code and hold.

- Q: (Important) Which spelling of the target's base is written? → A: When `PUBLIC_API_BASE` is set and `--api-base`
  is the same base by `sameApiBase`, `targetApiBase` returns the settings' spelling, in load and verify alike: that
  is what the target's API writes, a load and a verify typed differently agree, and a user name or password in
  `--api-base` (which `sameApiBase` ignores, as the host does not include it) is never written. Without
  `PUBLIC_API_BASE`, an `--api-base` carrying a user name or password is refused (exit 2, as an invalid flag).
- Q: (Nit 5) The source's base under the other scheme? → A: The refusal of the source's base also refuses the same
  host, port and path under the other scheme (`sameApiBaseAnyScheme`); the `PUBLIC_API_BASE` check keeps the
  schemes apart.
- Q: (Nits 1 to 4) Runbook. → A: Step 4's first dry run must report `0 already present`, otherwise stop, find out
  why and record it; the one-by-one Undo lists each backfilled id's prefix and removes only keys not in the record
  (uploads: only keys the dry run counted as to be written, as it has no record); the record folder is timestamped
  and the commands stop if it cannot be made; the confirmation list adds a fifth case (an account that may describe
  the bucket but not list its objects); the rehearsal's estimate leaves out the table rows, and step 2 on the day
  repeats the free-space check.

### Session 2026-12-15 (third review of pull request #108, answered by the agent)

All six findings were checked against the code and hold. One more place could echo a password: `--api-base`'s own
usage error printed the refused value raw; it now shows a user name and password as `***`.

- Q: (1) When may Undo trust `packs.out` / `icons.out`? → A: Only when the step 4b record shows a completed listing:
  `bucket.exit` 0 with the bucket named, and for each prefix `packs.exit` / `icons.exit` 0 or the prefix empty by
  the record's definition. Otherwise Undo removes only the bundle's keys and stops; step 4b's "If it fails" says so.
- Q: (2) Which report must show `0 already present`? → A: The first dry run, before any apply. A later report of the
  same cutover (a retry after an unknown outcome, step 5 run again) counts the files its own earlier attempt wrote.
- Q: (3) How does the operator find which keys were already present? → A: By comparing the bundle's file list
  (`bundle.json`) with a listing of each bucket; the runbook gives the commands. The tool's output is unchanged.
- Q: (4) The record block? → A: Run in a subshell, so `exit` leaves only the subshell; no `set -e`, as the block
  records gcloud's non-zero exit codes on purpose.
- Q: (5, 6) Rules for `PUBLIC_API_BASE` and `--api-base`? → A: `PUBLIC_API_BASE` takes the content base URL's rules
  (no query, no fragment, no user name or password), and `--api-base` inherits them: a usage error (exit 2) with the
  flags. `targetApiBase` refuses a user name or password first (exit 2), before any message that names a base, so
  the second review's scenario "a user name and password in --api-base never reach a document" becomes a refusal.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A public file without Cache-Control on GCS is a conflict (Priority: P1)

**Why this priority**: a file with the right bytes but no Cache-Control is served without the immutable cache time;
accepting it leaves prod's packs uncached.

**Independent Test**: put a public file with the bundle's bytes and no Cache-Control in a target content store
described as GCS, load.

**Acceptance Scenarios**:

1. **Given** a GCS target content store holding a bundle file with the same bytes and content type but no
   Cache-Control, **When** loaded (dry run), **Then** exit 8 naming `(Cache-Control none, not public, max-age=31536000,
   immutable)` and nothing written.
2. **Given** the same file in a `local` content store (unmarked target, bundle from local folders), **When** applied,
   **Then** the load succeeds and counts it as already present.

### User Story 2 - `--api-base` must agree with the target's own PUBLIC_API_BASE (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a target whose settings name `PUBLIC_API_BASE` A, **When** loaded with `--api-base` B, **Then** exit 5
   naming both A and B, nothing written.
2. **Given** the same, **When** verified with `--api-base` B, **Then** exit 5 naming both.
3. **Given** `PUBLIC_API_BASE` equal to `--api-base` after normalisation (a trailing `/`), **Then** the load runs.

### User Story 3 - The export warns about typed links under the source's base (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a source whose gameplay document holds a typed `linkUrl` under the source's base, **When** exported,
   **Then** the export succeeds (exit 0) and its report has a `warning:` line naming the version, the path and the URL.
2. **Given** a typed link under another host that only starts with the base's text, or a language left out, **Then**
   no warning for it.

### User Story 4 - Documents an operator can trust (Priority: P2)

**Acceptance Scenarios**:

1. The runbook records the content bucket's `static/packs/` and `static/icons/` listing before the apply, and its undo
   removes those prefixes whole only when that record is empty (nit 1).
2. The runbook's step 2 says more than one base listed is a code or data decision, and the preparation list has a
   rehearsal export against test (nit 4).
3. The runbook's "What steps 5b and 6 change" describes the backfill's delete and re-extract of copied pack files
   without a manifest (nit 6).
4. DEVSPEC 33.1 and `docs/content-copy.md` give the checks in the code's order (nit 3), and the Cache-Control rule by
   driver (nit 2).

### Edge Cases

- `PUBLIC_API_BASE` set but `--api-base` not given on an unmarked target: the settings are the base, as before.
- `PUBLIC_API_BASE` set on a marked target without `--api-base`: exit 2 as before (the flag is required there).
- A typed link equal to the base itself: warned.
- No source base known (no resolved URL and none given): no warning.

## Requirements *(mandatory)*

- **FR-001** (nit 2): On a target store whose driver is not `local`, a present bundle file whose Cache-Control differs
  from the one the load writes, a missing one counting as none, is a conflict (exit 8), before and during the apply.
  On `local` the Cache-Control is not compared.
- **FR-002** (nit 5): When `--api-base` is given and the target's `PUBLIC_API_BASE` is set and different (both
  normalised), the load and the verify refuse with exit 5 naming both values, before any write.
- **FR-003** (nit 7): The export lists every typed link under the source's API base in the kept gameplay document
  versions as `warning:` lines of its report; the exit code and the last line do not change.
- **FR-004** (nits 1, 4, 6): The runbook as in User Story 4.
- **FR-005** (nit 3 and the trace lines): DEVSPEC 33.1, `docs/content-copy.md` and the comment of `load.ts` give the
  code's order; the DEVSPEC and TESTSPEC trace targets cite each other's new versions.
- **FR-006**: Both documents keep their opening "not yet cleared to run against production" notice.

## Success Criteria *(mandatory)*

- **SC-001**: Every new scenario fails before its change and passes after; the full gates pass at every commit.
- **SC-002**: A reader of DEVSPEC 33.1 can list the load's checks in the order the code runs them.
- **SC-003**: An operator following the runbook removes nothing in the content bucket that was there before the load.

## Assumptions

- `npm run test:db` cannot run on this machine (no Docker); CI's `test-db` job runs the Postgres scenarios.
- Nobody runs a copy command against a real environment as part of this change.
