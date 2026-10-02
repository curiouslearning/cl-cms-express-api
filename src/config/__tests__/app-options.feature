Feature: App options derived from the environment
  The server entry builds createApp options from the validated environment.

  Scenario Outline: The server never honours the test identity header, whatever NODE_ENV says
    Given the environment "NODE_ENV=<mode>" and "ALLOW_MOCK_AUTH=true"
    When the server's app options are derived
    Then the test identity header should be off

    Examples:
      | mode        |
      | development |
      | test        |
      | production  |

  Scenario: Production turns on Secure cookies and HSTS and turns off the localhost CORS shortcut
    Given the environment "NODE_ENV=production" and "ALLOW_MOCK_AUTH=true"
    When the server's app options are derived
    Then Secure cookies and HSTS should be on
    And localhost origins should not be allowed
