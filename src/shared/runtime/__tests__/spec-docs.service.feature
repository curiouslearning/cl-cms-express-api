Feature: The spec documents' numbers, set at merge by script (Git Issue #137)
  A branch writes each changed spec document's change-log lines as a fragment (`docs/specs/changes/<issue>-<doc>.md`)
  and picks no version. `npm run specs:stamp`, run in the branch's last commit after merging `develop`, gives each
  document that has fragments its next version, joins the fragments into its change log, rewrites the trace targets
  and the TESTSPEC's counts, and removes the fragments. `npm run specs:check` (CI's `gates` job) fails on a malformed
  fragment, on counts that differ from the code and on a version or change log edited by hand next to fragments.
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

  Scenario: A feature file added since the stamp fails the check until a stamp
    Given a feature file "src/b/__tests__/b.service.feature" with 2 scenarios
    Then the check should fail with "count \"Scenario lines\": written \"3, of which 1"
    When the repository is stamped on "2026-12-18"
    Then the check should pass
    And "docs/specs/TESTSPEC.md" should still be at "v0.36"

  Scenario: A missing count row fails the check and the stamp
    Given the TESTSPEC has no row "MCP tools"
    Then the check should fail with "docs/specs/TESTSPEC.md: no count row \"MCP tools\""
    And stamping on "2026-12-18" should be refused with "no count row \"MCP tools\""

  Scenario: The counts are not checked while a TESTSPEC fragment is pending
    Given a feature file "src/b/__tests__/b.service.feature" with 2 scenarios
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
    And "docs/specs/PRD.md" should have the line "**Trace targets:** DEVSPEC v0.35 · UISPEC v0.1 · TESTSPEC v0.36"
    And "docs/specs/TESTSPEC.md" should have the line "**Trace targets:** PRD v0.22 (R-01…R-53) · DEVSPEC v0.35 · UISPEC v0.1"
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
    And a feature file "src/b/__tests__/b.service.feature" with 2 scenarios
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

  Scenario: A document whose Status line is not of the expected form is refused
    Given "docs/specs/DEVSPEC.md" has the Status line "**Status:** draft"
    And a fragment "137-devspec.md" with "- A Person — A change."
    Then stamping on "2026-12-18" should be refused with "docs/specs/DEVSPEC.md: no line \"**Status:** vX.Y (<note>) · **Last updated:** YYYY-MM-DD\""

  Scenario: A date that is not YYYY-MM-DD is refused
    Then stamping on "18-12-2026" should be refused with "the date must be YYYY-MM-DD"

  Scenario: The step files counted for each run are those Jest lists
    Then the step files this repository's settings count for "npm test" and "npm run test:db" should be those Jest lists
