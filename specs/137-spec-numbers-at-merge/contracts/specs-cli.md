# Contract: `npm run specs:stamp` and `npm run specs:check`

## Fragment

- Path: `docs/specs/changes/<issue>-<doc>.md`; `<issue>` digits, `<doc>` one of `prd`, `devspec`, `uispec`,
  `testspec` (the configured documents, lower case). Any other file in the folder is an error, except `README.md`.
- Content: one or more lines `- <author> — <sentence>` (an em dash between them, the sentence ending with `.`);
  blank lines ignored. A line that starts with a date is refused (the stamp adds it).

## `npm run specs:stamp [-- --dry-run] [-- --date YYYY-MM-DD]`

1. Reads every fragment; any error → exit 1, nothing written.
2. For each document with fragments: `**Status:** vX.Y (…) · **Last updated:** D` becomes
   `**Status:** vX.(Y+1) (Git Issue #n[, …]) · **Last updated:** <date>`; each fragment line, in issue order, is
   appended at the end of the `## <n>. Change log` section as `- <date> — <author> — <sentence>`.
3. Every document's `**Trace targets:**` line cites the configured documents' current versions.
4. The TESTSPEC count rows are rewritten from the code.
5. The fragments are removed. Prints one line per file changed; `--dry-run` prints the same and writes nothing.
6. A second run with no fragments changes nothing. Exit 0.

## `npm run specs:check [-- --base <git ref>]`

Exit 1, one line per problem, when:

- a fragment's name or a line is malformed;
- no TESTSPEC fragment is pending and a count row differs from the code (`TESTSPEC count "Feature files": written
  "…", counted "…"`) or is missing;
- with `--base`: a document with fragments has a Status version or a change-log section different from the base's.

Otherwise prints `spec documents: ok` and exits 0.

## Errors

- Usage: `usage: npm run specs:stamp -- [--dry-run] [--date YYYY-MM-DD] | npm run specs:check -- [--base <ref>]`.
- A document without a parsable `**Status:**` line or change-log section: named, exit 1.
