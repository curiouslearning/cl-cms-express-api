Feature: The published contract matches the server
  docs/openapi.yaml is the contract both cl-cms-express-api and cl-cms-app follow (decision D1).
  It must list exactly the routes the server mounts, with the credential each one requires.

  Background:
    Given the contract in "docs/openapi.yaml"
    And the routes the server mounts

  Scenario: Every mounted route is documented
    Then every mounted route should be in the contract

  Scenario: Every documented route is mounted
    Then every route in the contract should be mounted

  Scenario: Each operation's security matches its mount's access level
    Then each operation's security should match the access level of its mount

  Scenario: A route-level session guard makes its operation session-only (spec 024)
    Given a signed-in mount with a session-guarded route, an unguarded route, and routes after a router-level session guard
    Then the guarded route and the routes after the router-level guard should be session, the unguarded route signed-in

  Scenario: Every operation says which roles may call it
    Then every operation should declare its roles

  Scenario: Each operation's roles match the role guard the server mounts
    Then each operation's x-roles should equal the roles its mounted guards allow

  Scenario: Every operation with a path parameter documents the 400 for a malformed escape
    Then every operation whose path has a parameter should document a 400 response

  Scenario: The MCP mount stays, and stays documented, when MCP_ENABLED is false (spec 021)
    Then the "/api/mcp" mount should be a token mount whether MCP is on or off, with its POST documented

  Scenario Outline: Documenting a session-only operation with bearer security fails the contract check (spec 032 AC17, spec 036 AC13)
    Given the contract documents "POST <route>" with <security>
    Then the security check should report "POST <route>"

    Examples:
      | route                               | security               |
      | /api/revisions                      | bearerAuth, cookieAuth |
      | /api/revisions                      | bearerAuth             |
      | /api/revisions/{number}/rollback    | bearerAuth, cookieAuth |
      | /api/revisions/{number}/rollback    | bearerAuth             |

  Scenario: Every error code the revisions feature answers is in the Error schema's code enum (spec 032)
    Then the error codes thrown in "src/features/revisions" should be "MISSING_FILES, NOTHING_TO_PUBLISH, PUBLISH_INTERRUPTED, PUBLISH_NOT_RECORDED, PUBLISH_RUNNING, PUBLISH_TAKEN_OVER, PUBLISH_WRITE_FAILED, ROLLBACK_TARGET_LIVE, ROLLBACK_TARGET_NOT_PUBLISHED, STORAGE_UNAVAILABLE, V2_INVALID_FILE"
    And each of them should be in the Error schema's code enum
