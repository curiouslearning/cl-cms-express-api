Feature: Container image
  The Dockerfile is checked statically (no Docker daemon is available in the build environment).

  Scenario: The image builds in one stage and runs slim as a non-root user
    Given the repository's Dockerfile
    Then it should have a build stage and a runtime stage based on "node:22-bookworm-slim"
    And the runtime stage should install production dependencies only
    And the runtime stage should copy "dist" and "drizzle" from the build stage and nothing else from the repository
    And the runtime stage should run as the user "node"
    And the runtime stage should set "TRUST_PROXY=1"
    And it should expose port 3000
    And it should check health at "/health/live"
    And it should start with "node dist/server.js"

  Scenario: The image can run the migrations as a one-off (spec 015): node dist/db.js migrate
    Given the repository's Dockerfile
    Then the build stage should copy "scripts/db.ts" and "drizzle" from the repository
    Given the repository's Vite config
    Then it should build the entries "server" from "src/server.ts" and "db" from "scripts/db.ts"

  Scenario: The image carries the game developer spec the server reads at start-up (CLT-131)
    Given the repository's Dockerfile
    Then the build stage should copy "docs/game-developer-spec" from the repository
    And the build stage should copy "docs/game-developer-spec" after "RUN npm run build", so a spec edit does not rebuild
    And the runtime stage should copy "docs/game-developer-spec" from the build stage to "./docs/game-developer-spec"

  Scenario: A broken game developer spec stops the server with one log line, not a stack trace (CLT-131 T013)
    Given the server entry "src/server.ts"
    Then it should call "if (!(error instanceof DeveloperSpecLoadError)) throw error;"
    And it should call "logger.error('start-up failed', { err: error.message });"

  Scenario: The server closes its database when it shuts down (spec 015 T006)
    Given the server entry "src/server.ts"
    Then it should pass "close: closeDatabase(database)" to createShutdown

  Scenario: The server marks its database with CMS_DEPLOYMENT at start-up (spec 015 T012)
    Given the server entry "src/server.ts"
    Then it should call "markDatabaseDeployment({ db: database.db, deployment: env.CMS_DEPLOYMENT, logger })"

  Scenario: Secrets and local data never enter the build context
    Given the repository's .dockerignore
    Then it should exclude ".env", "data", "node_modules", "dist", "coverage" and ".git"
    And it should keep ".env.example"
