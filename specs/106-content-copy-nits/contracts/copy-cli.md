# Contract changes: the copy commands (delta to specs 084 and 105)

Flags, exit codes and report lines not named here are unchanged.

## copy-export

- New report lines, before the last line, one per typed link under the source's API base:
  `warning: typed link under the source's API base, copied unchanged: <version id> <JSON pointer in data>: <url>`.
  The exit code and the last line (`export: <n> row(s) in <n> tables, <n> file(s), <n> missing`) are unchanged.

## copy-load and copy-verify

- New refusal, exit 5, before the source-base check: `--api-base <B>` given while the target's `PUBLIC_API_BASE` is
  set to another value `<A>` (both normalised: absolute http(s) URL, trailing `/` removed). The message names both:
  `--api-base <B> is not the target's PUBLIC_API_BASE <A>: ...; nothing was written`.

## copy-load

- File conflicts (exit 8): on a target store whose driver is not `local`, a present file with no Cache-Control is
  compared as `none`: `<store> <key> (Cache-Control none, not <expected>)`. On `local` the Cache-Control is not
  compared.
