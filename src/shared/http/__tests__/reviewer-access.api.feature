Feature: What the reviewer roles can reach (Git Issue #61)
  Outside reviewers are refused everywhere unless a mount is opened to them on purpose. Every mounted operation is
  called, not a hand-written list, so a route added later is covered: a reviewer who reaches one that is not listed
  here fails this feature.

  Scenario Outline: A reviewer is refused every operation that is not listed
    Given a reviewer signed in with the role "<role>"
    When they call every operation that needs a credential
    Then the operations they were not refused should be "<reached>"

    Examples:
      | role           | reached                                          |
      | asset-reviewer | GET /api/review/assets, GET /api/review/languages |
      | game-reviewer  | GET /api/review/games, GET /api/review/languages  |

  Scenario: A route cannot hide from this feature in a router inside a router
    Given a mount whose router has another router inside
    Then listing its routes should fail with "/api/widgets: a router inside the router; list its routes here too"

  Scenario: The writes anyone can call without a credential change no content
    Then the public writes should be:
      | operation                  |
      | DELETE /api/session        |
      | POST /api/oauth/authorize  |
      | POST /api/oauth/register   |
      | POST /api/oauth/revoke     |
      | POST /api/oauth/token      |
      | POST /api/session          |

  Scenario Outline: Every registered MCP tool is refused to a reviewer
    Given a reviewer signed in with the role "<role>"
    Then no MCP tool should be listed or run for them, whatever their token's permission

    Examples:
      | role           |
      | asset-reviewer |
      | game-reviewer  |
