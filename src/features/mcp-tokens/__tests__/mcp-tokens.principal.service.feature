Feature: A bearer header resolves to a token principal

  Background:
    Given the allowlist has "admin@example.org" as "admin", "ed@example.org" as "user" and "con@example.org" as "contributor"

  Scenario Outline: A valid token gives its id, permission and a role capped by both the token and its owner
    The owner's own role is carried too, uncapped: the MCP admin tools read it (Git Issue #113).

    Given "<owner>" owns an "<permission>" token
    When the principal is resolved from that token as a Bearer header
    Then the principal should have that token's id, permission "<permission>", role "<role>" and owner role "<ownerRole>"

    Examples:
      | owner             | permission | role        | ownerRole   |
      | admin@example.org | edit       | user        | admin       |
      | admin@example.org | upload     | contributor | admin       |
      | ed@example.org    | edit       | user        | user        |
      | con@example.org   | edit       | contributor | contributor |
      | con@example.org   | upload     | contributor | contributor |

  Scenario Outline: Anything that is not a valid token of an allowlisted owner resolves to nothing
    Given "admin@example.org" owns an "edit" token
    When the principal is resolved from <header>
    Then there should be no principal

    Examples:
      | header                          |
      | no Authorization header         |
      | a Basic header                  |
      | a Bearer header without prefix  |
      | a Bearer header for an unknown crmcp_ token |

  Scenario: An owner who is off the allowlist resolves to nothing
    Given "gone@example.org" owns an "edit" token
    When the principal is resolved from that token as a Bearer header
    Then there should be no principal

  Scenario: A token created before its owner's current allowlist entry resolves to nothing (CLT-185)
    Given "ed@example.org" owns an "edit" token
    And the allowlist entry of "ed@example.org" was added after that token
    When the principal is resolved from that token as a Bearer header
    Then there should be no principal

  Scenario: A token resolves until its stored end, and not from then on (spec 070)
    Given "ed@example.org" owns an "edit" token ending at "2026-03-01T00:00:00Z"
    When the clock reads "2026-02-28T23:59:00Z"
    And the principal is resolved from that token as a Bearer header
    Then the principal should have that token's id, permission "edit" and role "user"
    And the connector verifier should report that token active
    When the clock reads "2026-03-01T00:00:00Z"
    And the principal is resolved from that token as a Bearer header
    Then there should be no principal
    And the connector verifier should report that token inactive
    And the connector verifier should refuse the raw token

  Scenario: A token without a stored end ends 90 days after its creation (spec 070)
    Given "ed@example.org" owns an "edit" token
    When the clock reads "2026-03-31T23:59:00Z"
    And the principal is resolved from that token as a Bearer header
    Then the principal should have that token's id, permission "edit" and role "user"
    When the clock reads "2026-04-01T00:00:00Z"
    And the principal is resolved from that token as a Bearer header
    Then there should be no principal

  Scenario Outline: A reviewer's token resolves to nothing, wherever it is used (Git Issue #61)
    Given "ed@example.org" owns an "<permission>" token
    And "ed@example.org" now has the role "<role>"
    When the principal is resolved from that token as a Bearer header
    Then there should be no principal
    And the connector verifier should refuse the raw token

    Examples:
      | permission | role           |
      | edit       | asset-reviewer |
      | upload     | game-reviewer  |
