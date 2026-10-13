Feature: Mock data needs no database; Postgres is opt-in (specs 005 and 008)
  Spec 005 removed the learners template and SQLite. Spec 008 added Postgres (Drizzle on `pg`) as an opt-in data
  source. These checks keep SQLite and learners out, keep schema changes on generated migrations, and keep the mock
  data source free of any database.

  Scenario: SQLite stays out and schema changes go through generated migrations
    Given the repository's package.json
    Then it should not depend on "better-sqlite3" or "@types/better-sqlite3"
    And no script should run "drizzle-kit push"

  Scenario: The learners feature stays removed
    Then the repository should have no "src/features/learners"

  Scenario: The contract documents no learners operation, tag or schema
    Given the contract in "docs/openapi.yaml"
    Then it should have no path starting with "/api/learners"
    And it should have no "learners" tag and no "Learner" schema

  Scenario: The learners routes are not mounted
    Given an app built the way the server entry builds it, from the environment:
      | name         | value |
      | NODE_ENV     | test  |
    When I GET "/api/learners" from it
    Then the response status should be 404

  Scenario: In mock mode the database variables are ignored and the instance becomes ready without a database
    Given an app built the way the server entry builds it, from the environment:
      | name                       | value       |
      | NODE_ENV                   | development |
      | DATA_SOURCE                | mock        |
      | DATABASE_URL               | not-a-url   |
      | PG_POOL_MAX                | lots        |
      | PG_POOL_IDLE_MS            | -1          |
      | PG_POOL_CONNECT_TIMEOUT_MS | never       |
    Then the loaded configuration should have no "DATABASE_URL" or "PG_POOL_MAX"
    When I GET "/health/ready" from it
    Then the response status should be 200
    And the response body should be {"status":"ready","checks":{"objectStore":"ok"}}
