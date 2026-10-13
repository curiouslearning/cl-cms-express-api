Feature: Database scripts (npm run db:migrate, db:seed, db:reset)
  The scripts create the schema from the committed migrations, load the fixtures, and return a local database to
  its freshly seeded state, without Docker and without superuser rights. Each scenario uses its own empty database.

  Background:
    Given an empty local database

  Scenario: Migrate then seed an empty database, then run both again: nothing changes
    When I run "migrate"
    And I run "seed"
    Then every table should hold its fixtures
    And I remember the contents of the database
    When I run "migrate"
    And I run "seed"
    Then the database should hold exactly the remembered contents
    And every migration should be recorded once

  Scenario: Seeding keeps what a developer changed
    Given the database is migrated and seeded
    When the language "es" is renamed "Castellano" in the database
    And I run "seed"
    Then the language "es" should still be named "Castellano"

  Scenario: Reset returns an edited database to the freshly seeded state
    Given the database is migrated and seeded
    And I remember the contents of the database
    When the language "es" is renamed "Castellano" in the database
    And the engine "ftm" is deleted from the database
    And an extra table is created in the database
    And I run "reset"
    Then the database should hold exactly the remembered contents
    And the extra table should be gone
    And every migration should be recorded once

  Scenario: Each script reports what it did
    When I run "migrate"
    Then it should report "db:migrate: done" and the database name without its password

  Scenario Outline: Seed and reset refuse a database that is not on this machine
    When I run "<command>" against "postgres://cms:s3cret@db.example.org:5432/cms"
    Then it should fail with "db:<command> only runs against a local database"
    And the message should not contain "s3cret"

    Examples:
      | command |
      | seed    |
      | reset   |

  Scenario: A missing DATABASE_URL is named
    When I run "migrate" without a DATABASE_URL
    Then it should fail with "DATABASE_URL"

  Scenario: An unknown command is refused with the usage
    When I run "drop-everything"
    Then it should fail with "usage: db <migrate|seed|reset>"
