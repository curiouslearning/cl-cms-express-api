Feature: Environment configuration
  Configuration is validated at startup so misconfiguration fails fast

  Scenario: Defaults are applied when variables are absent
    Given an empty environment
    When the configuration is loaded
    Then the port should be 3000
    And the environment should be "development"

  Scenario: An invalid port is rejected
    Given the environment variable "PORT" is set to "not-a-number"
    When the configuration is loaded
    Then loading should fail with a message mentioning "PORT"

  Scenario: CMS data comes from mocks by default
    Given an empty environment
    When the configuration is loaded
    Then the data source should be "mock"

  Scenario: CORS origins are read as a comma-separated list
    Given the environment variable "CORS_ORIGINS" is set to "https://cms.example.org, https://admin.example.org,"
    When the configuration is loaded
    Then the allowed CORS origins should be "https://cms.example.org,https://admin.example.org"

  Scenario: Mock auth is refused in production
    Given the environment variable "NODE_ENV" is set to "production"
    When the configuration is loaded
    Then loading should fail with a message mentioning "ALLOW_MOCK_AUTH"

  Scenario: Mock auth in production requires an explicit opt-in
    Given the environment variables "NODE_ENV=production" and "ALLOW_MOCK_AUTH=true"
    When the configuration is loaded
    Then the environment should be "production"

  Scenario: There is no default mock user
    Given the environment variable "MOCK_AUTH_DEFAULT_USER" is set to "admin@curiouslearning.org"
    When the configuration is loaded
    Then the configuration should not include "MOCK_AUTH_DEFAULT_USER"

  Scenario: Postgres mode reads the database settings, with defaults for the pool
    Given the environment:
      | name         | value                                  |
      | DATA_SOURCE  | postgres                               |
      | DATABASE_URL | postgres://cms:cms@localhost:5432/cms  |
    When the configuration is loaded
    Then the database settings should be "postgres://cms:cms@localhost:5432/cms" with a pool of 8, idle 30000 ms and connect timeout 10000 ms

  Scenario: The pool can be tuned in Postgres mode
    Given the environment:
      | name                       | value                                  |
      | DATA_SOURCE                | postgres                               |
      | DATABASE_URL               | postgresql://cms:cms@127.0.0.1/cms     |
      | PG_POOL_MAX                | 4                                      |
      | PG_POOL_IDLE_MS            | 0                                      |
      | PG_POOL_CONNECT_TIMEOUT_MS | 2000                                   |
    When the configuration is loaded
    Then the database settings should be "postgresql://cms:cms@127.0.0.1/cms" with a pool of 4, idle 0 ms and connect timeout 2000 ms

  Scenario Outline: Invalid database settings stop Postgres mode, naming the variable
    Given the environment:
      | name        | value    |
      | DATA_SOURCE | postgres |
      | <name>      | <value>  |
    When the configuration is loaded
    Then loading should fail with a message mentioning "<variable>" and "<reason>"

    Examples:
      | name                       | value                                 | variable                   | reason                                   |
      | PG_POOL_MAX                | 4                                     | DATABASE_URL               | required when DATA_SOURCE=postgres       |
      | DATABASE_URL               |                                       | DATABASE_URL               | required when DATA_SOURCE=postgres       |
      | DATABASE_URL               | mysql://cms:cms@localhost:3306/cms    | DATABASE_URL               | must be a postgres:// or postgresql://   |
      | DATABASE_URL               | data/app.db                           | DATABASE_URL               | must be a postgres:// or postgresql://   |

  Scenario Outline: Invalid pool settings stop Postgres mode, naming the variable
    Given the environment:
      | name         | value                                 |
      | DATA_SOURCE  | postgres                              |
      | DATABASE_URL | postgres://cms:cms@localhost:5432/cms |
      | <name>       | <value>                               |
    When the configuration is loaded
    Then loading should fail with a message mentioning "<name>" and ""

    Examples:
      | name                       | value |
      | PG_POOL_MAX                | 0     |
      | PG_POOL_IDLE_MS            | -1    |
      | PG_POOL_CONNECT_TIMEOUT_MS | soon  |

  Scenario: Mock mode does not read the database settings
    Given the environment:
      | name                       | value       |
      | DATA_SOURCE                | mock        |
      | DATABASE_URL               | data/app.db |
      | PG_POOL_MAX                | lots        |
      | PG_POOL_CONNECT_TIMEOUT_MS | never       |
    When the configuration is loaded
    Then there should be no database settings

  Scenario Outline: The server reports invalid configuration in one line and exits 1, without a stack trace
    Given the environment:
      | name   | value   |
      | <name> | <value> |
    When the server loads its configuration
    Then it should log one "start-up failed" line mentioning "<variable>"
    And the line should not contain a stack trace
    And the server should exit with code 1

    Examples:
      | name        | value        | variable        |
      | DATA_SOURCE | postgres     | DATABASE_URL    |
      | PORT        | not-a-number | PORT            |
      | LOG_LEVEL   | loud         | LOG_LEVEL       |
      | NODE_ENV    | production   | ALLOW_MOCK_AUTH |
      | DATA_SOURCE | sqlite       | DATA_SOURCE     |

  Scenario: The server starts on a valid configuration without logging or exiting
    Given an empty environment
    When the server loads its configuration
    Then nothing should be logged and the server should not exit

  Scenario: The GCS object store driver needs its bucket (spec 009)
    Given the environment variable "OBJECT_STORE_DRIVER" is set to "gcs"
    When the configuration is loaded
    Then loading should fail with a message mentioning "GCS_CMS_BUCKET"

  Scenario: An unknown object store driver is refused (spec 009)
    Given the environment variable "OBJECT_STORE_DRIVER" is set to "s3"
    When the configuration is loaded
    Then loading should fail with a message mentioning "OBJECT_STORE_DRIVER"

  Scenario: The public API base is optional (spec 010)
    Given an empty environment
    When the configuration is loaded
    Then the public API base should be unset

  Scenario Outline: The public API base is an absolute http(s) URL, kept without trailing slashes (spec 010)
    Given the environment variable "PUBLIC_API_BASE" is set to "<value>"
    When the configuration is loaded
    Then the public API base should be "<read>"

    Examples:
      | value                            | read                         |
      | https://cms-api.example.org      | https://cms-api.example.org  |
      | https://cms-api.example.org/     | https://cms-api.example.org  |
      |  http://localhost:3000//         | http://localhost:3000        |
      | https://example.org/cms/         | https://example.org/cms      |
      |                                  |                              |

  Scenario Outline: Anything else is refused, naming the variable (spec 010)
    Given the environment variable "PUBLIC_API_BASE" is set to "<value>"
    When the configuration is loaded
    Then loading should fail with a message mentioning "PUBLIC_API_BASE"

    Examples:
      | value                  |
      | cms-api.example.org    |
      | /api                   |
      | ftp://cms.example.org  |
