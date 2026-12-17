Feature: The spec documents' numbers, set at merge by script (Git Issue #137)
  A branch writes each changed spec document's change-log lines as a fragment (`docs/specs/changes/<issue>-<doc>.md`)
  and picks no version. `npm run specs:stamp`, run in the branch's last commit after merging `develop`, gives each
  document that has fragments its next version, joins the fragments into its change log, rewrites the trace targets
  and the TESTSPEC's counts, and removes the fragments. `npm run specs:check` (CI's `gates` job) fails on a malformed
  fragment, on counts that differ from the code and on a version or change log edited by hand next to fragments.
  The stamp also writes each feature file's row in the TESTSPEC's section tables and their `· N scenarios` headings,
  and puts section 42 entries (fragments `<issue>-testspec-42.md`) at the top of section 42, dated.
  These scenarios build a small repository in a temporary folder, with this repository's settings.

  Background:
    Given a repository with 2 feature files, 3 step files and 2 MCP tools, stamped

  Scenario: The counts are taken from the code
    Then the counted values should be:
      | row            | value                                                                                                                   |
      | Feature files  | 2 (`*.feature` under `src/` and `test/`)                                                                                |
      | Scenario lines | 3, of which 1 are `Scenario Outline` (each outline runs once per `Examples` row, so Jest reports more tests)          |
      | Step files     | 3 `*.steps.ts`: 2 run in `npm test`, 2 run in `npm run test:db` (some run in both)                                      |
      | MCP tools      | 2 (entries in `docs/mcp-tools.md`, which `mcp.contract.feature` keeps equal to the registered tools)                   |
    And the check should pass

  Scenario: A wrong written count fails the check, naming both values
    Given the TESTSPEC row "Feature files" says "7 (wrong)"
    Then the check should fail with "docs/specs/TESTSPEC.md: count \"Feature files\": written \"7 (wrong)\", counted \"2 (`*.feature`"

  Scenario: A feature file added since the stamp fails the check until a stamp with a TESTSPEC fragment
    Given a feature file "src/b/__tests__/b.service.feature" with 2 scenarios and a row in section 3
    Then the check should fail with "count \"Scenario lines\": written \"3, of which 1"
    And stamping on "2026-12-18" should be refused with "docs/specs/TESTSPEC.md: the counts differ from the code and no TESTSPEC fragment is pending; add a line saying so to docs/specs/changes/<issue>-testspec.md"
    Given a fragment "137-testspec.md" with "- A Person — Section 3 counts the new file."
    When the repository is stamped on "2026-12-18"
    Then the check should pass
    And "docs/specs/TESTSPEC.md" should still be at "v0.37"

  Scenario: A missing count row fails the check and the stamp
    Given the TESTSPEC has no row "MCP tools"
    Then the check should fail with "docs/specs/TESTSPEC.md: no count row \"MCP tools\""
    And stamping on "2026-12-18" should be refused with "no count row \"MCP tools\""

  Scenario: The counts are not checked while a TESTSPEC fragment is pending
    Given a feature file "src/b/__tests__/b.service.feature" with 2 scenarios and a row in section 3
    And a fragment "137-testspec.md" with "- A Person — Section 1 counts the new file."
    Then the check should pass

  Scenario: One fragment gives its document the next version and a change-log line
    Given a fragment "137-devspec.md" with "- A Person — Section 34 describes the check."
    When the repository is stamped on "2026-12-18"
    Then "docs/specs/DEVSPEC.md" should have the line "**Status:** v0.35 (Git Issue #137) · **Last updated:** 2026-12-18"
    And the change log of "docs/specs/DEVSPEC.md" should end with:
      """
      - 2026-12-17 — A Person — The last line before.
      - 2026-12-18 — A Person — Section 34 describes the check.
      """
    And "docs/specs/PRD.md" should have the line "**Trace targets:** DEVSPEC v0.34 · UISPEC v0.1 · TESTSPEC v0.36"
    And "docs/specs/TESTSPEC.md" should have the line "**Trace targets:** PRD v0.22 (R-01…R-53) · DEVSPEC v0.34 · UISPEC v0.1"
    And only "docs/specs/DEVSPEC.md" should have changed
    And "docs/specs/PRD.md" should still be at "v0.22"
    And no fragment should be left
    And the check should pass

  Scenario: Two fragments for one document make one version, their lines in issue order
    Given a fragment "140-testspec.md" with "- B Person — Section 9 counts the review's scenarios."
    And a fragment "137-testspec.md" with "- A Person — Section 1 is written by script."
    When the repository is stamped on "2026-12-18"
    Then "docs/specs/TESTSPEC.md" should have the line "**Status:** v0.37 (Git Issues #137, #140) · **Last updated:** 2026-12-18"
    And the change log of "docs/specs/TESTSPEC.md" should end with:
      """
      - 2026-12-17 — A Person — The last line before.
      - 2026-12-18 — A Person — Section 1 is written by script.
      - 2026-12-18 — B Person — Section 9 counts the review's scenarios.
      """
    And the change log of "docs/specs/TESTSPEC.md" should be followed by "## 45. A section after the change log"

  Scenario: A fragment of several lines adds each of them
    Given a fragment "137-prd.md" with:
      """
      - A Person — R-45 names the check.

      - A Person — The review fixed a word.
      """
    When the repository is stamped on "2026-12-18"
    Then the change log of "docs/specs/PRD.md" should end with:
      """
      - 2026-12-18 — A Person — R-45 names the check.
      - 2026-12-18 — A Person — The review fixed a word.
      """

  Scenario Outline: The next version raises the minor number
    Given "docs/specs/UISPEC.md" is at "<before>"
    And a fragment "137-uispec.md" with "- A Person — A change."
    When the repository is stamped on "2026-12-18"
    Then "docs/specs/UISPEC.md" should still be at "<after>"

    Examples:
      | before | after  |
      | v0.1   | v0.2   |
      | v0.9   | v0.10  |
      | v1.19  | v1.20  |

  Scenario: A second stamp changes nothing
    Given a fragment "137-devspec.md" with "- A Person — A change."
    When the repository is stamped on "2026-12-18"
    Then stamping again on "2026-12-19" should change nothing

  Scenario: Only the Status, trace targets, count rows and change log change; ids and section numbers stay
    Given a fragment "137-devspec.md" with "- A Person — A change."
    And a fragment "137-testspec.md" with "- A Person — A change."
    And a feature file "src/b/__tests__/b.service.feature" with 2 scenarios and a row in section 3
    When the repository is stamped on "2026-12-18"
    Then every other line of the documents should be unchanged

  Scenario Outline: A malformed fragment is refused, naming it, and nothing is written
    Given a fragment "<name>" with "<line>"
    Then the check should fail with "<problem>"
    And stamping on "2026-12-18" should be refused with "<problem>"

    Examples:
      | name           | line                                     | problem                                                              |
      | notes.md       | - A Person — A change.                   | docs/specs/changes/notes.md: a fragment is named <issue>-<document>.md |
      | 137-readme.md  | - A Person — A change.                   | docs/specs/changes/137-readme.md: unknown document "readme"           |
      | 137-prd.md     |                                          | docs/specs/changes/137-prd.md: no change-log line                     |
      | 137-prd.md     | A change.                                | docs/specs/changes/137-prd.md:1: expected "- <author> — <one sentence>." |
      | 137-prd.md     | - A Person — no full stop                | docs/specs/changes/137-prd.md:1: expected "- <author> — <one sentence>." |
      | 137-prd.md     | - 2026-12-18 — A Person — A change.      | docs/specs/changes/137-prd.md:1: no date in a fragment; the stamp adds it |

  Scenario: A document with CRLF line endings is refused, saying what to do
    Given "docs/specs/DEVSPEC.md" has CRLF line endings
    And a fragment "137-devspec.md" with "- A Person — A change."
    Then the check should fail with "docs/specs/DEVSPEC.md: CRLF line endings; save the file with LF line endings (your editor's line-ending setting, or dos2unix docs/specs/DEVSPEC.md)"
    And stamping on "2026-12-18" should be refused with "docs/specs/DEVSPEC.md: CRLF line endings; save the file with LF line endings"

  Scenario: A fragment with CRLF line endings is refused, saying what to do
    Given a fragment "137-devspec.md" with CRLF line endings and the line "- A Person — A change."
    Then the check should fail with "docs/specs/changes/137-devspec.md: CRLF line endings; save the file with LF line endings (your editor's line-ending setting, or dos2unix docs/specs/changes/137-devspec.md)"
    And stamping on "2026-12-18" should be refused with "docs/specs/changes/137-devspec.md: CRLF line endings"

  Scenario: A fragment sentence ending with a question mark is refused, saying what to do
    Given a fragment "137-prd.md" with "- A Person — Does R-45 name the check?"
    Then the check should fail with "docs/specs/changes/137-prd.md:1: the sentence ends with \"?\"; end it with a full stop (write the question as a statement)"

  Scenario: A document whose Status line is not of the expected form is refused
    Given "docs/specs/DEVSPEC.md" has the Status line "**Status:** draft"
    And a fragment "137-devspec.md" with "- A Person — A change."
    Then stamping on "2026-12-18" should be refused with "docs/specs/DEVSPEC.md: no line \"**Status:** vX.Y (<note>) · **Last updated:** YYYY-MM-DD\""

  Scenario: A date that is not YYYY-MM-DD is refused
    Then stamping on "18-12-2026" should be refused with "the date must be YYYY-MM-DD"

  Scenario: Each section table row and its heading count the scenarios of the code
    Given a feature file "src/a/__tests__/a.service.feature" with 3 scenarios
    And a fragment "137-testspec.md" with "- A Person — A change."
    When the repository is stamped on "2026-12-18"
    Then "docs/specs/TESTSPEC.md" should have the line "| `a.service.feature` | 3 | test |"
    And "docs/specs/TESTSPEC.md" should have the line "## 4. More feature files · 3 scenarios [auto]"
    And "docs/specs/TESTSPEC.md" should have the line "| `a.api.feature` | 2 (1 outline) | test |"
    And "docs/specs/TESTSPEC.md" should have the line "## 3. Feature files · 2 scenarios [auto]"
    And the check should pass

  Scenario: A wrong count in a section table row or heading fails the check, naming both values
    Given the TESTSPEC's row for "a.service.feature" counts "7"
    And the TESTSPEC's heading of section 3 counts 9 scenarios
    Then the check should fail with "docs/specs/TESTSPEC.md: section 4, `a.service.feature`: written \"7\", counted \"1\""
    And the check should fail with "docs/specs/TESTSPEC.md: section 3 heading: written \"· 9 scenarios\", counted \"· 2 scenarios\""

  Scenario: A heading of one scenario (singular) is counted like any other
    Given a feature file "src/a/__tests__/a.service.feature" with 2 scenarios
    Then the check should fail with "docs/specs/TESTSPEC.md: section 4 heading: written \"· 1 scenario\", counted \"· 2 scenarios\""

  Scenario: "Example:" counts as a scenario and "Scenario Template:" as an outline
    Given a feature file "src/c/__tests__/c.service.feature" with a row in section 3 and the text:
      """
      Feature: C
        Example: one
        Scenario Template: two <n>
          Examples:
            | n |
            | 1 |
      """
    And a fragment "137-testspec.md" with "- A Person — Section 3 counts the new file."
    When the repository is stamped on "2026-12-18"
    Then "docs/specs/TESTSPEC.md" should have the line "| `src/c/__tests__/c.service.feature` | 2 (1 outline) | test |"
    And "docs/specs/TESTSPEC.md" should have the line "| Scenario lines | 5, of which 2 are `Scenario Outline` (each outline runs once per `Examples` row, so Jest reports more tests) |"

  Scenario: A feature file with no row in a section table fails the check and the stamp
    Given a feature file "src/b/__tests__/b.service.feature" with 2 scenarios
    And a fragment "137-testspec.md" with "- A Person — A change."
    Then the check should fail with "src/b/__tests__/b.service.feature: no row in a TESTSPEC section table (add one; the stamp writes its count)"
    And stamping on "2026-12-18" should be refused with "src/b/__tests__/b.service.feature: no row in a TESTSPEC section table"

  Scenario: A feature file with two rows fails the check
    Given the TESTSPEC's section 4 has a row for "a.api.feature"
    Then the check should fail with "src/a/__tests__/a.api.feature: 2 rows in the TESTSPEC section tables; keep one"

  Scenario: A row by base name that two feature files share fails the check, asking for the path
    Given a feature file "src/b/__tests__/a.service.feature" with 1 scenarios and a row in section 3
    Then the check should fail with "docs/specs/TESTSPEC.md: section 4, `a.service.feature`: names several files; write its path"

  Scenario: A row naming no feature file fails the check
    Given the TESTSPEC's section 3 has a row for "gone.feature"
    Then the check should fail with "docs/specs/TESTSPEC.md: section 3, `gone.feature`: no such feature file"

  Scenario: A section 42 fragment is dated and put at the top of section 42
    Given a fragment "137-testspec-42.md" with "**The branch's full gates (Git Issue #137).** All pass."
    And a fragment "137-testspec.md" with "- A Person — Section 42 gives the branch's full gates."
    When the repository is stamped on "2026-12-18"
    Then section 42 of "docs/specs/TESTSPEC.md" should begin with:
      """
      **The branch's full gates (Git Issue #137), 2026-12-18.** All pass.

      **An earlier run, 2026-12-17.** All pass.
      """
    And "docs/specs/TESTSPEC.md" should still be at "v0.37"
    And no fragment should be left

  Scenario: A section 42 fragment needs a change-log line of its issue
    Given a fragment "137-testspec-42.md" with "**A run.** All pass."
    Then the check should fail with "docs/specs/changes/137-testspec-42.md: needs a change-log line in docs/specs/changes/137-testspec.md"
    And stamping on "2026-12-18" should be refused with "needs a change-log line in docs/specs/changes/137-testspec.md"

  Scenario Outline: A malformed section fragment is refused, naming it
    Given a fragment "<name>" with "<text>"
    And a fragment "137-testspec.md" with "- A Person — A change."
    Then the check should fail with "<problem>"
    And stamping on "2026-12-18" should be refused with "<problem>"

    Examples:
      | name               | text                              | problem                                                                                                   |
      | 137-testspec-42.md | A run. All pass.                  | docs/specs/changes/137-testspec-42.md: expected a paragraph "**<title>.** <text>" (no date: the stamp adds it) |
      | 137-testspec-42.md | **A run.**                        | docs/specs/changes/137-testspec-42.md: expected a paragraph "**<title>.** <text>" (no date: the stamp adds it) |
      | 137-testspec-42.md | **A run, 2026-12-18.** All pass.  | docs/specs/changes/137-testspec-42.md: no date in a fragment; the stamp adds it                           |
      | 137-devspec-42.md  | **A run.** All pass.              | docs/specs/changes/137-devspec-42.md: no section fragments for "devspec-42" (testspec-42)                 |

  Scenario: The step files counted for each run are those Jest lists
    Then the step files this repository's settings count for "npm test" and "npm run test:db" should be those Jest lists

  Scenario Outline: The entry refuses unknown arguments with its usage
    When "npm run specs" is run with "<arguments>"
    Then it should exit 1 printing "usage: npm run specs:stamp -- [--dry-run] [--all] [--date YYYY-MM-DD] | npm run specs:check -- [--base <git ref>] [--require-stamped]"

    Examples:
      | arguments            |
      | (none)               |
      | frobnicate           |
      | stamp --date         |
      | check --base         |
      | check --dry-run      |
      | stamp --require-stamped |
      | check --all          |

  Scenario: A dry run prints what the stamp would change and writes nothing
    Given the repository is committed in git as "137-work"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "stamp --dry-run --date 2026-12-18"
    Then it should exit 0 printing "would write docs/specs/DEVSPEC.md"
    And it should have printed "would remove docs/specs/changes/137-devspec.md"
    And "docs/specs/DEVSPEC.md" should still be at "v0.34"
    And the fragment "137-devspec.md" should still be there

  Scenario: The entry stamps, then the check passes
    Given the repository is committed in git as "137-work"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "stamp --date 2026-12-18"
    Then it should exit 0 printing "wrote docs/specs/DEVSPEC.md"
    And "docs/specs/DEVSPEC.md" should still be at "v0.35"
    And no fragment should be left
    When "npm run specs" is run with "check"
    Then it should exit 0 printing "spec documents: ok"

  Scenario: The entry's check fails on a wrong count
    Given the repository is committed in git as "develop"
    And the TESTSPEC row "MCP tools" says "70"
    When "npm run specs" is run with "check"
    Then it should exit 1 printing "count \"MCP tools\": written \"70\", counted \"2 (entries"

  Scenario: The entry's stamp refuses a malformed fragment and writes nothing
    Given the repository is committed in git as "137-work"
    And a fragment "137-devspec.md" with "A change."
    When "npm run specs" is run with "stamp --date 2026-12-18"
    Then it should exit 1 printing "docs/specs/changes/137-devspec.md:1: expected"
    And "docs/specs/DEVSPEC.md" should still be at "v0.34"

  Scenario: A Status version edited by hand next to fragments fails the check against the base
    Given the repository is committed in git as "develop"
    And on a branch, "docs/specs/DEVSPEC.md" is at "v0.35"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "check --base develop"
    Then it should exit 1 printing "docs/specs/DEVSPEC.md: the **Status:** version was changed by hand (v0.34 → v0.35) next to fragments"

  Scenario: A change log edited by hand next to fragments fails the check against the base
    Given the repository is committed in git as "develop"
    And on a branch, "docs/specs/DEVSPEC.md" has the change-log line "- 2026-12-18 — A Person — A change."
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "check --base develop"
    Then it should exit 1 printing "docs/specs/DEVSPEC.md: the change log was edited by hand next to fragments"

  Scenario: On a branch with fragments, a Status version changed by hand in a document with no fragment fails the check
    Given the repository is committed in git as "develop"
    And on a branch, "docs/specs/PRD.md" is at "v0.23"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "check --base develop"
    Then it should exit 1 printing "docs/specs/PRD.md: the **Status:** version was changed by hand (v0.22 → v0.23) next to fragments"

  Scenario: On a branch with fragments, a Status note changed by hand in a document with no fragment fails the check
    Given the repository is committed in git as "develop"
    And on a branch, "docs/specs/UISPEC.md" has the Status line "**Status:** v0.1 (another note) · **Last updated:** 2026-12-18"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "check --base develop"
    Then it should exit 1 printing "docs/specs/UISPEC.md: the **Status:** line was changed by hand next to fragments"

  Scenario: On a branch with fragments, a change log edited by hand in a document with no fragment fails the check
    Given the repository is committed in git as "develop"
    And on a branch, "docs/specs/PRD.md" has the change-log line "- 2026-12-18 — A Person — A change."
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "check --base develop"
    Then it should exit 1 printing "docs/specs/PRD.md: the change log was edited by hand next to fragments"

  Scenario: A branch under the old rule (hand edits, no fragments) passes the check against the base
    Given the repository is committed in git as "develop"
    And on a branch, "docs/specs/DEVSPEC.md" is at "v0.35"
    And on a branch, "docs/specs/DEVSPEC.md" has the change-log line "- 2026-12-18 — A Person — A change."
    When "npm run specs" is run with "check --base develop"
    Then it should exit 0 printing "spec documents: ok"

  Scenario: An unknown base is refused
    Given the repository is committed in git as "develop"
    When "npm run specs" is run with "check --base no-such-branch"
    Then it should exit 1 printing "unknown base \"no-such-branch\""

  Scenario: A pull request into main refuses a fragment that was not stamped (--require-stamped)
    Given the repository is committed in git as "develop"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "check --require-stamped"
    Then it should exit 1 printing "docs/specs/changes/137-devspec.md: not stamped; a pull request into main carries no fragment (run npm run specs:stamp on the branch before it merges into develop; a fragment already on develop needs a fix-up branch from develop that runs npm run specs:stamp -- --all)"

  Scenario: --require-stamped checks the counts even with a TESTSPEC fragment pending
    Given the repository is committed in git as "develop"
    And the TESTSPEC row "MCP tools" says "70"
    And a fragment "137-testspec.md" with "- A Person — A change."
    When "npm run specs" is run with "check --require-stamped"
    Then it should exit 1 printing "count \"MCP tools\": written \"70\", counted \"2 (entries"

  Scenario: --require-stamped passes with only the README in the fragments folder
    Given the repository is committed in git as "develop"
    And a fragment "README.md" with "# Change-log fragments"
    When "npm run specs" is run with "check --require-stamped"
    Then it should exit 0 printing "spec documents: ok"

  Scenario: A stamp refuses a fragment of another issue than the branch's, unless --all
    Given the repository is committed in git as "140-other"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "stamp --date 2026-12-18"
    Then it should exit 1 printing "docs/specs/changes/137-devspec.md: belongs to issue #137, not to this branch's #140 (left by another branch?); remove it, or pass --all to stamp it"
    And "docs/specs/DEVSPEC.md" should still be at "v0.34"
    When "npm run specs" is run with "stamp --all --date 2026-12-18"
    Then it should exit 0 printing "wrote docs/specs/DEVSPEC.md"
    And "docs/specs/DEVSPEC.md" should still be at "v0.35"

  Scenario: A stamp on a branch whose name gives no issue is refused unless --all
    Given the repository is committed in git as "develop"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "stamp --date 2026-12-18"
    Then it should exit 1 printing "cannot tell this branch's issue from its name \"develop\" (<issue>-<short-name>); pass --all to stamp every fragment"

  Scenario: Without git on the PATH, the entry stops saying what to do
    Given the repository is committed in git as "develop"
    And git is not on the PATH
    When "npm run specs" is run with "check --base develop"
    Then it should exit 1 printing "the gate container needs git: "
    And it should have printed "env.README.md"

  Scenario: Without git on the PATH, a scenario that runs git stops saying what to do
    Given git is not on the PATH
    Then running git in a scenario should fail with "the gate container needs git: "

  Scenario Outline: The stamp date is today in UTC, whatever the machine's time zone
    Given the repository is committed in git as "137-work"
    And a fragment "137-devspec.md" with "- A Person — A change."
    When "npm run specs" is run with "stamp" in the time zone "<zone>"
    Then "docs/specs/DEVSPEC.md" should be dated today in UTC

    Examples:
      | zone       |
      | Etc/GMT-14 |
      | Etc/GMT+12 |

  Scenario: The entry counts only the files git tracks, so a stray untracked feature file changes nothing
    Given the repository is committed in git as "develop"
    And a feature file "src/b/__tests__/b.service.feature" with 2 scenarios
    When "npm run specs" is run with "check"
    Then it should exit 0 printing "spec documents: ok"

  Scenario: Outside a git repository the entry's check is refused
    When "npm run specs" is run with "check"
    Then it should exit 1 printing "not in a git repository as git sees it, and the counts are taken from the files git tracks"
    And it should have printed "a git worktree's .git points outside the mount"
    And it should have printed "\"dubious ownership\""
    And it should have printed "safe.directory"
    And it should have printed "env.README.md"

  Scenario: The npm scripts run the entry
    Then the "specs:stamp" script should be "tsx scripts/specs.ts stamp"
    And the "specs:check" script should be "tsx scripts/specs.ts check"

  Scenario: Two branches that each change the DEVSPEC and the TESTSPEC merge one after the other with no conflict
    Given the repository is committed in git as "develop"
    And branch "140-one" from "develop" changes section 1 of the DEVSPEC and the TESTSPEC, adds a feature file with its row in section 3 and fragments, a section 42 entry among them
    And branch "141-two" from "develop" changes section 2 of the DEVSPEC and the TESTSPEC, adds a feature file with its row in section 4 and fragments, a section 42 entry among them
    When "140-one" merges "develop", is stamped on "2026-12-18" and merges into "develop"
    And "141-two" merges "develop", is stamped on "2026-12-19" and merges into "develop"
    Then no merge should have had a conflict
    And on "develop", "docs/specs/DEVSPEC.md" should have the line "**Status:** v0.36 (Git Issue #141) · **Last updated:** 2026-12-19"
    And on "develop", "docs/specs/TESTSPEC.md" should have the line "**Status:** v0.38 (Git Issue #141) · **Last updated:** 2026-12-19"
    And the change log of "docs/specs/DEVSPEC.md" should end with:
      """
      - 2026-12-18 — A Person — Issue 140 changes section 1.
      - 2026-12-19 — A Person — Issue 141 changes section 2.
      """
    And "docs/specs/DEVSPEC.md" should have the line "Section 1 was changed by issue 140."
    And "docs/specs/DEVSPEC.md" should have the line "Section 2 was changed by issue 141."
    And "docs/specs/TESTSPEC.md" should have the line "| `src/b140/__tests__/b.service.feature` | 1 | test |"
    And "docs/specs/TESTSPEC.md" should have the line "## 3. Feature files · 3 scenarios [auto]"
    And "docs/specs/TESTSPEC.md" should have the line "| `src/b141/__tests__/b.service.feature` | 1 | test |"
    And "docs/specs/TESTSPEC.md" should have the line "## 4. More feature files · 2 scenarios [auto]"
    And section 42 of "docs/specs/TESTSPEC.md" should begin with:
      """
      **The full gates of issue 141, 2026-12-19.** All pass.

      **The full gates of issue 140, 2026-12-18.** All pass.

      **An earlier run, 2026-12-17.** All pass.
      """
    And "docs/specs/DEVSPEC.md" should have the line "**Trace targets:** PRD v0.22 (R-01…R-53) · UISPEC v0.1 · TESTSPEC v0.38"
    And "docs/specs/PRD.md" should have the line "**Trace targets:** DEVSPEC v0.34 · UISPEC v0.1 · TESTSPEC v0.36"
    And no fragment should be left
    And the check should pass
