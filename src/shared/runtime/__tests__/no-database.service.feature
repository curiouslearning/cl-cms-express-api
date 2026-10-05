Feature: The API runs without a database (spec 005)
  The learners template, SQLite and Drizzle were removed. These checks keep them out until Postgres (B-LATER-1)
  is added on purpose.

  Scenario: No SQLite or Drizzle package is a dependency
    Given the repository's package.json
    Then it should not depend on "better-sqlite3", "@types/better-sqlite3", "drizzle-orm" or "drizzle-kit"
    And it should have no "db:generate", "db:migrate" or "db:studio" script

  Scenario: The removed files and folders stay removed
    Then the repository should have no "src/features/learners", "src/shared/db", "drizzle" or "drizzle.config.ts"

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

  Scenario: Leftover database variables are ignored and the instance still becomes ready
    Given an app built the way the server entry builds it, from the environment:
      | name           | value       |
      | NODE_ENV       | development |
      | DATA_SOURCE    | mock        |
      | DATABASE_URL   | data/app.db |
      | MIGRATIONS_DIR | drizzle     |
    Then the loaded configuration should have no "DATABASE_URL" or "MIGRATIONS_DIR"
    When I GET "/health/ready" from it
    Then the response status should be 200
    And the response body should be {"status":"ready","checks":{"objectStore":"ok"}}
