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

  Scenario: The review assignment mount stays, and stays documented, when REVIEWERS_ENABLED is off (Git Issue #62)
    Then the "/api/review-assignments" mount should have the same documented routes whether reviewers are on or off, served only when on
    And every operation under "/api/review-assignments" should say it answers 404 while "REVIEWERS_ENABLED" is off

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

  Scenario: No description is cut at an unquoted comma (Git Issue #172)
    Then every key of the contract should be an OpenAPI or JSON Schema keyword

  Scenario Outline: The keyword check finds what a comma cuts off (Git Issue #172)
    When the keys of the contract <yaml> are checked
    Then the unknown keys should be "<unknown>"

    Examples:
      | yaml                                                              | unknown                                     |
      | paths: { /api/x: { get: { description: Removed, or none. } } }    | paths > /api/x > get > or none.             |
      | components: { schemas: { A: { items: { title: One, two: 2 } } } } | components > schemas > A > items > two      |
      | paths: { /api/x: { get: { description: 'Removed, or none.' } } }  |                                             |
      | components: { schemas: { A: { properties: { two: {} } } } }       |                                             |
      | components: { schemas: { A: { example: { two: 2 } } } }           |                                             |
      | components: { schemas: { A: { example: { two: null } } } }        |                                             |
      | components: { schemas: { A: { description: Old, deprecated } } }  | components > schemas > A > deprecated       |
      | components: { schemas: { A: { properties: { b: {}, two } } } }    | components > schemas > A > properties > two |
      | components: { schemas: { A: { description: One, default } } }     | components > schemas > A > default          |
      | components: { schemas: { A: { description: One, example: } } }    | components > schemas > A > example          |
      | components: { schemas: { A: { default: null } } }                 |                                             |

  Scenario: No description or summary is cut at an unquoted number sign (Git Issue #171)
    Then no description or summary of the contract should be cut short

  Scenario Outline: The text check finds a text cut short (Git Issue #171)
    When the texts of the contract <yaml> are checked
    Then the texts cut short should be "<cut>"

    Examples:
      | yaml                                                      | cut           |
      | get: { summary: The log (Git Issue #63\n) }               | get > summary |
      | description: Since Git Issue #63                          | description   |
      | description: Takes `from, or nothing                      | description   |
      | description: 'Closed ) before it opens ('                 | description   |
      | description: 'Since Git Issue #63, `[from, to]` (both)'   |               |
      | description: 'The time is in `[from, to)`, or (from, to]' |               |
      | description: 'Takes [from, to, or (nothing)'              | description   |
      | description: Costs # of items                             | description   |
      | description: Ends well. # a note to the next editor       | description   |
      | properties: { summary: { description: Ends well. } }      |               |
      | example: { summary: 'Half (' }                            |               |
