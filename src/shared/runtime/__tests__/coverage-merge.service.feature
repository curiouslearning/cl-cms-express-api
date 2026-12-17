Feature: Merging the Postgres shards' coverage (Git Issue #131)
  CI runs `npm run test:db` as four shards with the coverage threshold off; `test-db` merges their
  `coverage-final.json` reports with `npm run test:db:merge-coverage` and applies the threshold of `jest.db.config.ts`
  to the whole suite. Local `npm run test:db` stays one run with the threshold on.

  Scenario: Two shards' reports of the same file add up
    Given a shard report where "src/a.ts" covers statements "1" and branch paths "1, 0"
    And a shard report where "src/a.ts" covers statements "2" and branch paths "0, 1"
    When the 2 reports are merged against a threshold of 80
    Then the merged totals should be 100% for "branches", "functions", "lines" and "statements"
    And the merge should pass

  Scenario: A file one shard never loaded counts as covered when another shard covers it
    Given a shard report where "src/a.ts" was never loaded
    And a shard report where "src/a.ts" covers statements "1, 2" and branch paths "1, 1"
    When the 2 reports are merged against a threshold of 80
    Then the merged totals should be 100% for "branches", "functions", "lines" and "statements"
    And the merge should pass

  Scenario: A total below the threshold fails, naming each metric below it
    Given a shard report where "src/a.ts" covers statements "1" and branch paths "1, 0"
    When the 1 report is merged against a threshold of 80
    Then the merge should fail naming "branches", "lines" and "statements"
    And the merged total for "branches" should be 50%

  Scenario: A total exactly at the threshold passes
    Given a shard report where "src/a.ts" covers statements "1" and branch paths "1, 1"
    And a shard report where "src/b.ts" covers statements "1" and branch paths "1, 1"
    When the 2 reports are merged against a threshold of 50
    Then the merge should pass

  Scenario Outline: The wrong number of reports fails before merging
    Given a shard report where "src/a.ts" covers statements "1, 2" and branch paths "1, 1"
    And a shard report where "src/b.ts" covers statements "1, 2" and branch paths "1, 1"
    When the reports are merged expecting <expected> against a threshold of 80
    Then the merge should be refused with "expected <expected> coverage reports, found 2"

    Examples:
      | expected |
      | 4        |
      | 1        |

  Scenario: The merged report an earlier merge left in the folder is not counted as a shard
    Given a shard report where "src/a.ts" covers statements "1, 2" and branch paths "1, 1"
    And the merged report of an earlier merge in the folder
    When the 1 report is merged against a threshold of 80
    Then the merge should pass

  Scenario Outline: The entry refuses a missing or non-integer number of reports
    Given a shard report where "src/a.ts" covers statements "1, 2" and branch paths "1, 1"
    When "npm run test:db:merge-coverage" is run on the folder with the count "<count>"
    Then it should exit 1 printing "usage: npm run test:db:merge-coverage -- <dir> <expected number of reports>"
    And it should write no merged report

    Examples:
      | count  |
      | (none) |
      | 2.5    |
      | four   |
      | 0      |

  Scenario: The entry fails when a shard's report is missing
    Given a shard report where "src/a.ts" covers statements "1, 2" and branch paths "1, 1"
    And a shard report where "src/b.ts" covers statements "1, 2" and branch paths "1, 1"
    And a shard report where "src/c.ts" covers statements "1, 2" and branch paths "1, 1"
    When "npm run test:db:merge-coverage" is run on the folder with the count "4"
    Then it should exit 1 printing "expected 4 coverage reports, found 3"
    And it should write no merged report

  Scenario: The entry writes the merged report and prints the totals when the merge passes
    Given a shard report where "src/a.ts" covers statements "1" and branch paths "1, 0"
    And a shard report where "src/a.ts" covers statements "2" and branch paths "0, 1"
    When "npm run test:db:merge-coverage" is run on the folder with the count "2"
    Then it should exit 0 printing "branches: 100% (threshold 80%)"
    And it should write the merged report of "src/a.ts"

  Scenario: The merge applies the threshold of jest.db.config.ts
    Then the merge threshold should be 80% for "branches", "functions", "lines" and "statements"

  Scenario: Local npm run test:db is unchanged: one run with the threshold on
    Then the "test:db" script should be "jest --config jest.db.config.ts --runInBand --coverage"
    And the "test:db:merge-coverage" script should run "scripts/merge-db-coverage.ts"
