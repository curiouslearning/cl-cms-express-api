# Change-log fragments

A branch does not append to a spec document's change log or pick its `**Status:**` version (Git Issue #137). For each
document it changes it adds one file here, `<issue>-<document>.md` (`<document>` is `prd`, `devspec`, `uispec` or
`testspec`), holding one or more lines:

```text
- <author> — <one sentence>.
```

No date: `npm run specs:stamp`, run in the branch's last commit after merging `develop`, adds the date, gives the
document its next version, joins the lines into its change log, writes the TESTSPEC's counts and removes the files.
`npm run specs:check` (CI's `gates` job) refuses a malformed fragment. The rules are in `CLAUDE.md` and the
constitution ("Living Specs (SDAD) and Spec Kit").
