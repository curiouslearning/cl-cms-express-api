# Change-log fragments

A branch does not append to a spec document's change log or pick its `**Status:**` version (Git Issue #137). For each
document it changes it adds one file here, `<issue>-<document>.md` (`<document>` is `prd`, `devspec`, `uispec` or
`testspec`), holding one or more lines:

```text
- <author> — <one sentence>.
```

Each sentence ends with a full stop (write a question as a statement); the file has LF line endings.

A TESTSPEC section 42 entry (a branch's full gates) is a fragment too, `<issue>-testspec-42.md`, one paragraph
with a bold title and no date, next to a line in the same issue's `testspec` fragment:

```text
**<title>.** <text>
```

The stamp writes it at the top of section 42 as `**<title>, YYYY-MM-DD.** <text>`.

No date: `npm run specs:stamp`, run in the branch's last commit after merging `develop`, adds the date, gives the
document its next version, joins the lines into its change log, writes the TESTSPEC's counts (section 1's rows, the
section tables' counts and headings) and removes the files.
`npm run specs:check` (CI's `gates` job) refuses a malformed fragment. The rules are in `CLAUDE.md` and the
constitution ("Living Specs (SDAD) and Spec Kit").
