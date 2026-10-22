Feature: Planning a schema rollback (spec 016)
  A rollback undoes applied migrations newest first. It is planned from the image's journal and the database's
  tracking rows (`drizzle.__drizzle_migrations`, whose `created_at` is the journal entry's `when`). No database is
  contacted in these scenarios.

  Background:
    Given a journal of "0000_a, 0001_b, 0002_c, 0003_d"

  Scenario: Rolling back to a tag undoes the newer applied migrations, newest first
    Given the database has applied "0000_a, 0001_b, 0002_c, 0003_d"
    When I plan a rollback to "0001_b"
    Then the plan should roll back "0003_d, 0002_c"
    And the plan should go from "0003_d" to "0001_b"

  Scenario: Rolling back to the head plans nothing (re-running is safe)
    Given the database has applied "0000_a, 0001_b"
    When I plan a rollback to "0001_b"
    Then the plan should roll back ""
    And the plan should go from "0001_b" to "0001_b"

  Scenario: Rolling back to none undoes every applied migration
    Given the database has applied "0000_a, 0001_b"
    When I plan a rollback to "none"
    Then the plan should roll back "0001_b, 0000_a"
    And the plan should go from "0001_b" to "none"

  Scenario: An empty database rolled back to none plans nothing
    Given the database has applied ""
    When I plan a rollback to "none"
    Then the plan should roll back ""
    And the plan should go from "none" to "none"

  Scenario: Rolling back a number of steps
    Given the database has applied "0000_a, 0001_b, 0002_c"
    When I plan a rollback of 2 steps
    Then the plan should roll back "0002_c, 0001_b"
    And the plan should go from "0002_c" to "0000_a"

  Scenario Outline: A target that cannot be reached is a usage error
    Given the database has applied "0000_a, 0001_b"
    When I plan a rollback to "<target>"
    Then planning should fail with exit code 2 and "<message>"

    Examples:
      | target  | message                                                                          |
      | 0009_zz | --to 0009_zz is not a migration of this image (this image knows 0000_a … 0003_d) |
      | 0003_d  | --to 0003_d is not applied (head is 0001_b): nothing to roll back to             |

  Scenario: More steps than are applied is a usage error
    Given the database has applied "0000_a, 0001_b"
    When I plan a rollback of 3 steps
    Then planning should fail with exit code 2 and "--steps 3 is more than the 2 applied migration(s)"

  Scenario: A database migrated by a newer image is refused
    Given the database has applied "0000_a, 0001_b" and a migration created at 99999
    When I plan a rollback to "0000_a"
    Then planning should fail with exit code 6 and "1 applied migration(s) this image does not know (created_at 99999)"

  Scenario Outline: The head as status prints it
    Given the database has applied "<applied>"
    Then the head should be "<head>"
    And the pending migrations should be "<pending>"

    Examples:
      | applied        | head   | pending                |
      |                | none   | 0000_a, 0001_b, 0002_c, 0003_d |
      | 0000_a, 0001_b | 0001_b | 0002_c, 0003_d         |
      | 0000_a, 0001_b, 0002_c, 0003_d | 0003_d |        |

  Scenario: The head of a database migrated by a newer image is unknown
    Given the database has applied "0000_a, 0001_b" and a migration created at 99999
    Then the head should be "unknown"
    And the pending migrations should be ""

  Scenario Outline: Exit codes and labels of db command errors
    When a db command fails with <error>
    Then the exit code should be <code> and the outcome "<outcome>"

    Examples:
      | error                     | code | outcome |
      | a usage error             | 2    | usage   |
      | a data-loss refusal       | 3    | refused |
      | an irreversible refusal   | 4    | refused |
      | a deployment refusal      | 5    | refused |
      | an unknown-migration refusal | 6 | refused |
      | a plain error             | 1    | failed  |
      | a thrown string           | 1    | failed  |
