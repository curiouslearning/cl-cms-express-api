# Contract changes: the copy commands (delta to specs 084 and 105)

Flags, exit codes and report lines not named here are unchanged.

## copy-export

- New report lines, before the last line, one per typed link under the source's API base:
  `warning: typed link under the source's API base, copied unchanged: <version id> <JSON pointer in data>: <url>`.
  The exit code is unchanged. The last line counts them (review of #108):
  `export: <n> row(s) in <n> tables, <n> file(s), <n> missing, <n> typed link warning(s)`. The scan compares the
  scheme, host and port as the base check below does.

## copy-load and copy-verify

- New refusal, exit 5, before the source-base check: `--api-base <B>` given while the target's `PUBLIC_API_BASE` is
  set to another base `<A>`, compared as URLs (scheme and host in any case, the default port written or not, trailing
  `/` removed; the path keeps its case; review of #108). The message names both:
  `--api-base <B> is not the target's PUBLIC_API_BASE <A>: ...; nothing was written`.
- When `PUBLIC_API_BASE` is set and `--api-base` is the same base, the base written (load) and expected (verify) is
  `PUBLIC_API_BASE` as spelled in the settings, not as typed (second review of #108).
- `--api-base` takes `PUBLIC_API_BASE`'s rules (third review of #108): an absolute http(s) URL with no query, no
  fragment and no user name or password; anything else is a usage error (exit 2) with the flags, whose message shows
  a user name and password as `***`. The service refuses a user name or password first as well (exit 2,
  `--api-base must not carry a user name or password; nothing was written`), so no message shows them.
- The source-base refusal (exit 5) compares the same way and also refuses the source's host, port and path under the
  other scheme.

## copy-load

- File conflicts (exit 8): on a target store whose driver is not `local`, a present file with no Cache-Control is
  compared as `none`: `<store> <key> (Cache-Control none, not <expected>)`. On `local` the Cache-Control is not
  compared.
