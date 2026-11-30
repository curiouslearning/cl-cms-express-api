Feature: Authorization across every registered tool (spec 021, T027)
  The permission matrix is checked over `registry.tools()`, not over a hand-written list, so a tool added later is
  covered without touching this file. An `upload` token sees and calls the read and upload tools (reserving engine and
  book slugs, CLT-159); an `edit` token of an admin or user sees them all; the owner's role is read on every call; a
  removed owner's token authenticates to nothing.

  Scenario: An upload token lists exactly the read and upload tools and is refused every edit tool
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools are exactly the registered read and upload tools
    And every registered edit tool is refused with FORBIDDEN

  Scenario Outline: An edit token owned by <owner> lists <lists>
    Given an "edit" token owned by <owner>
    When I list the tools
    Then the listed tools are <lists>

    Examples:
      | owner          | lists                       |
      | an "admin"     | all the registered tools    |
      | a "user"       | all the registered tools    |
      | a "contributor"| exactly the registered read and upload tools |

  Scenario: An owner demoted to contributor loses the edit tools immediately
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tools are all the registered tools
    Given the token's owner is demoted to "contributor"
    When I list the tools
    Then the listed tools are exactly the registered read and upload tools
    And every registered edit tool is refused with FORBIDDEN

  Scenario: A removed owner's token is refused at authenticate
    Given an "edit" token owned by a "user"
    And the token's owner is removed
    Then the token should authenticate to nothing

  Scenario: Every write tool, called once, is logged once with its tool and token and nothing secret
    Given an "edit" token owned by a "user"
    When I call every registered write tool once with its sample input
    Then every registered write tool has a sample input
    And every call succeeded
    And each write tool was logged once as "mcp tool write" with its name, the token id and its affected ids
    And no log line contains the token or an uploaded file
