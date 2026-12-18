# Contract: the copy commands after Git Issue #105

Changes to `specs/084-content-copy/contracts/copy-cli.md` only.

## copy-export

`db copy-export --out <dir> [--exclude-language <code>]... [--allow-missing] [--api-base <url>]`

- `--api-base` (else `PUBLIC_API_BASE`): the source's API base. Invalid URL: exit 2.
- Resolved URLs present and no base: exit 2. A resolved URL not starting with `<base>/`: exit 1, listed, no manifest.
- Reads every moved table in one snapshot.
- Report adds `uploads store: <driver> <name>` and `content store: <driver> <name>` and `api base: <base or none>`.

## copy-load

`db copy-load --bundle <dir> [--apply] [--deployment <name>] [--uploads-bucket <name>] [--content-bucket <name>] [--api-base <url>]`

Checks, in order: flags (2); marker vs `--deployment` (5); target head (6, 7); bundle version and checksums (1); source
deployment (5); **stores (5)**; **target API base needed and unknown (2)**; bundle head (7); empty target (8); file
conflicts (8).

Stores (5): local driver on a marked target; gcs driver without both bucket flags or with a flag that differs from the
configuration; a bucket flag with the local driver; a target bucket equal to the bundle's source bucket.

Apply: files first, outside any transaction, create-only (a key taken meanwhile with the same bytes is present; other
bytes: exit 8, no row written); then one transaction under the lock: empty check, rows (resolved documents rebased),
counters. A failure: exit 1 listing the files written; the message says to run the dry run again when the commit's
outcome is unknown (8: committed, 0: not).

Report adds the stores, `api base: <from> -> <to>` and `resolved documents: <n> rebased` (or `unchanged`).

## copy-verify

`db copy-verify --bundle <dir> [--api-base <url>]`

- Per table: `table <name>: bundle <n>, target <n>, ok | DIFFERS | contents DIFFER` (counts, then digests).
- Reads the target's tables in one snapshot. Report names the stores and the API base.
