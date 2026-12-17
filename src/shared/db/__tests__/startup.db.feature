Feature: Start-up against a database that cannot serve
  The real errors the server meets at start-up produce the hints (startup.service.feature).

  Scenario: An unmigrated database asks for the migrations
    Given a database client whose tables have not been created
    When the CMS starts on Postgres repositories
    Then the start-up should fail with an explanation containing "npm run db:migrate"

  Scenario: A database nobody listens for says it cannot be reached
    Given a database client for a port where nothing listens
    When the CMS starts on Postgres repositories
    Then the start-up should fail with an explanation containing "cannot reach Postgres at 127.0.0.1:1"

  Scenario: A migrated and seeded database starts
    Given a database client for the seeded test database
    When the CMS starts on Postgres repositories
    Then the start-up should succeed

  Scenario: The first start gives every language its language manifest; the next start makes none (#121)
    Given a database client for the seeded test database
    When the CMS starts on Postgres repositories
    Then every language should have one language manifest, made by "system" at version 1
    When the CMS starts on Postgres repositories
    Then the start-up should succeed
    And every language should have one language manifest, made by "system" at version 1
