Feature: The published contract matches the server
  docs/openapi.yaml is the contract both cl-cms-express-api and cl-cms-app follow (decision D1).
  It must list exactly the routes the server mounts, with the credential each one requires, and exactly the error
  codes the server sends.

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

  Scenario: Every error code the API sends is in the Error schema's code enum (spec 110)
    Given the error codes the API sends, read from "src" with the tests left out
    Then each of them should be in the Error schema's code enum

  Scenario: Every code in the Error schema's code enum is one the API sends (spec 110)
    Given the error codes the API sends, read from "src" with the tests left out
    Then every code in the Error schema's code enum should be one of them

  Scenario Outline: The search finds a code however its error is built (spec 110)
    When the error codes are read from the source <source>
    Then the codes found should be "<found>"

    Examples:
      | source                                                    | found                |
      | throw new CodedConflictError('SINGLE_QUOTED', 'Taken')    | SINGLE_QUOTED        |
      | throw new CodedConflictError("DOUBLE_QUOTED", "Taken")    | DOUBLE_QUOTED        |
      | throw new UnprocessableEntityError(`BACKTICKS`, 'Bad')    | BACKTICKS            |
      | super(503, 'STATUS_FIRST', 'Down')                        | STATUS_FIRST         |
      | new AppError(status, 'STATUS_IN_A_VARIABLE', 'Bad')       | STATUS_IN_A_VARIABLE |
      | super(\n  409,\n  'ON_ITS_OWN_LINE',\n  message,\n)        | ON_ITS_OWN_LINE      |
      | envelope(400, 'FROM_THE_HANDLER', 'Bad')                  | FROM_THE_HANDLER     |
      | super(status, code, description)                          |                      |
      | super(message)                                            |                      |
