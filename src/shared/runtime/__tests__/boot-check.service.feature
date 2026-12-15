Feature: CI boot check of the built server
  `scripts/ci/boot-check.sh` builds the server, starts `node dist/server.js` on the in-memory data source, waits for
  `/health/live` and `/health/ready` to answer 200 and stops it with SIGTERM (constitution Principle VI; spec 074).
  It runs under bash with stub `npm`, `node` and `curl` commands that record their calls: the stub `node` stays up
  until SIGTERM and `curl` answers the status set per scenario, so no build, server or network is needed. The real
  boot is run by the `gates` job in CI.

  Scenario: The built server boots, answers both health checks and shuts down cleanly
    When the boot check runs
    Then it should succeed
    And npm should have been called with "run build"
    And node should have been called with "dist/server.js"
    And the server should have run with
      | variable        | value      |
      | DATA_SOURCE     | mock       |
      | NODE_ENV        | production |
      | ALLOW_MOCK_AUTH | true       |
      | MCP_ENABLED     | true       |
      | PORT            | 5719       |
    And curl should have asked for "http://127.0.0.1:5719/health/live" before "http://127.0.0.1:5719/health/ready"
    And the server should have been stopped with SIGTERM
    And the output should say "boot check passed"
    And no temporary files should remain

  Scenario: The check waits while the server is not answering yet
    Given the server answers nothing to the first 3 requests
    When the boot check runs
    Then it should succeed
    And curl should have asked for "/health/live" at least 4 times

  Scenario: The port comes from BOOT_CHECK_PORT
    Given "BOOT_CHECK_PORT" is "5799"
    When the boot check runs
    Then it should succeed
    And the server should have run with
      | variable | value |
      | PORT     | 5799  |
    And curl should have asked for "http://127.0.0.1:5799/health/live" before "http://127.0.0.1:5799/health/ready"

  Scenario: A server that exits during start-up fails the check at once, with its output
    Given the server exits at start-up saying "start-up failed: MCP_ENABLED required"
    When the boot check runs
    Then it should fail saying "the server exited before /health/live answered 200"
    And the error output should include "start-up failed: MCP_ENABLED required"

  Scenario: A readiness check that never answers 200 fails the check and stops the server
    Given "/health/ready" answers 503
    And "BOOT_CHECK_TIMEOUT_SECONDS" is "2"
    When the boot check runs
    Then it should fail saying "/health/ready did not answer 200 within 2s (last status 503)"
    And the server should have been stopped with SIGTERM
    And no temporary files should remain

  Scenario: A failed build never starts the server
    Given the build fails
    When the boot check runs
    Then it should fail
    And node should not have been called

  Scenario: A server that does not shut down cleanly fails the check
    Given the server exits with 1 on SIGTERM
    When the boot check runs
    Then it should fail saying "the server did not shut down cleanly (exit 1)"

  Scenario: A server that exits by itself after answering both checks fails the check (Git Issue #74 review)
    Given the server exits with 0 after answering "/health/ready"
    When the boot check runs
    Then it should fail saying "the server had already exited before it was stopped"
    And no temporary files should remain

  Scenario: A server that ignores SIGTERM is killed and fails the check (Git Issue #74 review)
    Given the server ignores SIGTERM
    And "BOOT_CHECK_STOP_SECONDS" is "1"
    When the boot check runs
    Then it should fail saying "the server did not stop within 1s of SIGTERM"
    And the server should have been stopped with SIGTERM
    And no temporary files should remain

  Scenario Outline: Invalid settings are refused before building
    Given "<variable>" is "<value>"
    When the boot check runs
    Then it should fail saying "<variable> must be a positive integer"
    And npm should not have been called

    Examples:
      | variable                   | value |
      | BOOT_CHECK_PORT            | http  |
      | BOOT_CHECK_TIMEOUT_SECONDS | 0     |
      | BOOT_CHECK_STOP_SECONDS    | soon  |

  Scenario: A port above 65535 is refused before building
    Given "BOOT_CHECK_PORT" is "70000"
    When the boot check runs
    Then it should fail saying "BOOT_CHECK_PORT must be a port number (1 to 65535)"
    And npm should not have been called
