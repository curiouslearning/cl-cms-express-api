Feature: db backfill-packs on Postgres (spec 034, CLT-205)
  The command backfills the content items of a real database: their packs and icons go to the content store and their
  pack values to the rows. It is guarded like register-library: --deployment on a marked database, schema at head.

  Background:
    Given a migrated database seeded with the content item fixtures, none extracted
    And their stored ZIPs and icons in a local uploads folder, and an empty content store

  Scenario: A dry run reports what it would do and writes nothing
    When I run backfill-packs with the arguments "--dry-run"
    Then it should not have failed
    And the report should mention "dry run: nothing is written"
    And the report should mention "would do: 13, skipped: 0, failed: 0, missing: 0"
    And the content store should be empty
    And no row should have pack values

  Scenario: A real run fills every row and the content store; a second run skips everything
    When I run backfill-packs with the arguments ""
    Then it should not have failed
    And the report should mention "db:backfill-packs: done"
    And the report should mention "done: 13, skipped: 0, failed: 0, missing: 0"
    And every row should record its stored manifest's total bytes and file count
    And every language row should record its public icon's size and SHA-256
    When I run backfill-packs with the arguments ""
    Then it should not have failed
    And the report should mention "done: 0, skipped: 13, failed: 0, missing: 0"

  Scenario: A missing stored ZIP exits 1 with the whole report, after backfilling the other items
    Given the stored ZIP of the item ending in "07" is gone
    When I run backfill-packs with the arguments ""
    Then it should fail with exit code 1 naming "1 item(s) failed or are missing a stored file"
    And the failure's report should mention "missing: the stored ZIP"
    And the failure's report should mention "done: 12, skipped: 0, failed: 0, missing: 1"

  Scenario Outline: A deployment name that does not match refuses before anything is written, exit code 5
    Given the database is marked as "<marker>"
    When I run backfill-packs with the arguments "<args>"
    Then it should fail with exit code 5 naming "<message>"
    And the content store should be empty
    And no row should have pack values

    Examples:
      | marker | args              | message                                     |
      | test   |                   | confirm with --deployment test              |
      | test   | --deployment prod | does not match the database's marker "test" |
      |        | --deployment test | the database is not marked as a deployment  |

  Scenario: A marked database is backfilled when --deployment names it
    Given the database is marked as "test"
    When I run backfill-packs with the arguments "--deployment test"
    Then it should not have failed
    And the report should mention "done: 13, skipped: 0, failed: 0, missing: 0"

  Scenario: A schema that is not at head refuses, exit code 7, before anything is written
    Given the schema is rolled back one migration
    When I run backfill-packs with the arguments ""
    Then it should fail with exit code 7 naming "the schema is not at head"
    And the content store should be empty

  Scenario: A second run while one holds the lock refuses, exit code 1, before anything is written (code review, T008)
    Given another session holds the backfill-packs lock
    When I run backfill-packs with the arguments ""
    Then it should fail with exit code 1 naming "another backfill-packs is running on this database"
    And the content store should be empty
    And no row should have pack values
    When that session releases the lock
    And I run backfill-packs with the arguments ""
    Then it should not have failed
    And the report should mention "done: 13, skipped: 0, failed: 0, missing: 0"

  Scenario: Wrong flags are a usage error, exit code 2
    When I run backfill-packs with the arguments "--force"
    Then it should fail with exit code 2 naming "usage: db backfill-packs"
