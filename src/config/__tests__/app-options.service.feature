Feature: App options derived from the environment
  The server entry builds createApp options from the validated environment.

  Scenario Outline: The server never honours the test identity header, whatever NODE_ENV says
    Given the environment "NODE_ENV=<mode>", "ALLOW_MOCK_AUTH=true" and "MCP_ENABLED=true"
    When the server's app options are derived
    Then the test identity header should be off

    Examples:
      | mode        |
      | development |
      | test        |
      | production  |

  Scenario: Production turns on Secure cookies and HSTS and turns off the localhost CORS shortcut
    Given the environment "NODE_ENV=production", "ALLOW_MOCK_AUTH=true" and "MCP_ENABLED=true"
    When the server's app options are derived
    Then Secure cookies and HSTS should be on
    And localhost origins should not be allowed

  Scenario: The public API base reaches the app (spec 010)
    Given the environment "PUBLIC_API_BASE=https://cms-api.example.org/" and "NODE_ENV=development"
    When the server's app options are derived
    Then the app's public API base should be "https://cms-api.example.org"

  Scenario: The Firebase settings reach the app (spec 012)
    Given the environment:
      | name                 | value                       |
      | AUTH_PROVIDER        | firebase                    |
      | FIREBASE_PROJECT_ID  | cl-cms-test                 |
      | FIREBASE_WEB_API_KEY | AIzaTest_key-123            |
      | FIREBASE_AUTH_DOMAIN | cl-cms-test.firebaseapp.com |
      | FIREBASE_TENANT_ID   | cms-abc12                   |
    When the server's app options are derived
    Then the app should use Firebase auth for project "cl-cms-test" with the tenant "cms-abc12"

  Scenario: Mock auth gets no Firebase settings (spec 012)
    Given the environment "AUTH_PROVIDER=mock" and "NODE_ENV=development"
    When the server's app options are derived
    Then the app should use mock auth without Firebase settings

  Scenario Outline: Only the test deployment seeds the test admins at start-up (MIGRATION.md M23)
    Given the environment "CMS_DEPLOYMENT=<deployment>" and "NODE_ENV=development"
    When the server's start-up options are derived
    Then the test admins should <seeded> seeded

    Examples:
      | deployment | seeded |
      | test       | be     |
      | production | not be |
      | staging    | not be |
      | testing    | not be |
      |            | not be |

  Scenario Outline: Reviewer accounts are off unless the environment switches them on (Git Issue #61)
    Given the environment "REVIEWERS_ENABLED=<value>" and "NODE_ENV=development"
    When the server's app options are derived
    Then the app's reviewer accounts should be switched <state>

    Examples:
      | value | state |
      | true  | on    |
      | 1     | on    |
      | false | off   |
      | 0     | off   |

  Scenario: Reviewer accounts are off when the environment says nothing (Git Issue #61)
    Given the environment "NODE_ENV=production", "ALLOW_MOCK_AUTH=true" and "MCP_ENABLED=true"
    When the server's app options are derived
    Then the app's reviewer accounts should be switched off

  Scenario: The library import concurrency reaches the app
    Given the environment "MCP_UPSERT_CONCURRENCY=2" and "MCP_RATE_MAX=7"
    When the server's app options are derived
    Then the app's library import concurrency should be 2

  Scenario: The MCP settings reach the app (spec 021)
    Given the environment "MCP_RATE_MAX=7" and "MCP_WRITE_RATE_MAX=3"
    When the server's app options are derived
    Then the app's MCP settings should be enabled true, rate 7, write rate 3 and result limit 262144

  Scenario: The MCP result limit reaches the app (CLT-158)
    Given the environment "MCP_MAX_RESULT_BYTES=4096" and "MCP_RATE_MAX=7"
    When the server's app options are derived
    Then the app's MCP settings should be enabled true, rate 7, write rate 30 and result limit 4096

  Scenario: The pack limits reach the app (spec 028)
    Given the environment "PACK_MAX_FILES=10" and "PACK_MAX_BYTES=2048"
    When the server's app options are derived
    Then the app's pack limits should be 10 files and 2048 bytes
