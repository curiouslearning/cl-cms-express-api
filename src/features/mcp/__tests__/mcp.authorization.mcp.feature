Feature: Authorization across every registered tool (spec 021, T027)
  The permission matrix is checked over `registry.tools()`, not over a hand-written list, so a tool added later is
  covered without touching this file. A probe tool that requires `admin` makes sure the admin level is checked even
  where no real admin tool would be listed. An `upload` token sees and calls the read and upload tools (reserving engine and
  book slugs, CLT-159); an `edit` token of a user sees them and the edit tools; an `edit` token of an admin sees them
  all, the admin tools included (Git Issue #113); the owner's role is read on every call; a removed owner's token
  authenticates to nothing.

  Scenario: An upload token lists exactly the read and upload tools and is refused every edit and admin tool
    Given a probe tool "probe_admin" that requires "admin" and echoes its input
    And an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools are exactly the registered read and upload tools
    And every registered edit tool is refused with FORBIDDEN
    And every registered admin tool is refused with FORBIDDEN

  Scenario Outline: An edit token owned by <owner> lists <lists>
    Given a probe tool "probe_admin" that requires "admin" and echoes its input
    And an "edit" token owned by <owner>
    When I list the tools
    Then the listed tools are <lists>

    Examples:
      | owner          | lists                       |
      | an "admin"     | all the registered tools    |
      | a "user"       | all the registered tools but the admin tools |
      | a "contributor"| exactly the registered read and upload tools |

  Scenario: A user's edit token is refused every admin tool
    Given a probe tool "probe_admin" that requires "admin" and echoes its input
    And an "edit" token owned by a "user"
    Then every registered admin tool is refused with FORBIDDEN

  Scenario: An owner demoted to contributor loses the edit tools immediately
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tools are all the registered tools but the admin tools
    Given the token's owner is demoted to "contributor"
    When I list the tools
    Then the listed tools are exactly the registered read and upload tools
    And every registered edit tool is refused with FORBIDDEN

  Scenario: An admin demoted to user loses the admin tools on the next call
    Given a probe tool "probe_admin" that requires "admin" and echoes its input
    And an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tools are all the registered tools
    Given the token's owner is demoted to "user"
    When I list the tools
    Then the listed tools are all the registered tools but the admin tools
    And every registered admin tool is refused with FORBIDDEN

  Scenario: A removed owner's token is refused at authenticate
    Given an "edit" token owned by a "user"
    And the token's owner is removed
    Then the token should authenticate to nothing

  Scenario: Every write tool, called once, is logged once with its tool and token and nothing secret
    Given an "edit" token owned by an "admin"
    When I call every registered write tool once with its sample input
    Then every registered write tool has a sample input
    And every call succeeded
    And each write tool was logged once as "mcp tool write" with its name, the token id and its affected ids
    And no log line contains the token or an uploaded file
    And each write tool that stores something left one change entry naming it and the token's owner, and the check-only tools none (Git Issue #118)
