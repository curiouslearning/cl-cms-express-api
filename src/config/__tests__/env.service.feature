Feature: Environment configuration
  Configuration is validated at startup so misconfiguration fails fast

  Scenario: Defaults are applied when variables are absent
    Given an empty environment
    When the configuration is loaded
    Then the port should be 5713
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

  Scenario Outline: A value of REVIEWERS_ENABLED other than true, false, 1 or 0 stops the start-up (Git Issue #61)
    Given the environment variable "REVIEWERS_ENABLED" is exactly "<value>"
    When the configuration is loaded
    Then loading should fail with a message mentioning "REVIEWERS_ENABLED"

    Examples:
      | value       |
      |             |
      | TRUE        |
      | yes         |
      | {space}true |

  Scenario: Mock auth is refused in production
    Given the environment variable "NODE_ENV" is set to "production"
    When the configuration is loaded
    Then loading should fail with a message mentioning "ALLOW_MOCK_AUTH"

  Scenario: Mock auth in production requires an explicit opt-in
    Given the environment:
      | name            | value      |
      | NODE_ENV        | production |
      | ALLOW_MOCK_AUTH | true       |
      | MCP_ENABLED     | true       |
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
      | AUTH_PROVIDER | firebase   | FIREBASE_PROJECT_ID |
      | OBJECT_STORE_DRIVER | gcs  | GCS_CONTENT_BUCKET  |
      | OBJECT_STORE_DRIVER | gcs  | CONTENT_PUBLIC_BASE_URL |

  Scenario: The server starts on a valid configuration without logging or exiting
    Given an empty environment
    When the server loads its configuration
    Then nothing should be logged and the server should not exit

  Scenario Outline: A CDN purge setting is trimmed, and empty means unset (Git Issue #49)
    Given the environment variable "<variable>" is set to "<value>"
    When the configuration is loaded
    Then the CDN purge setting "<variable>" should be "<read>"

    Examples:
      | variable                     | value      | read       |
      | CLOUDFLARE_ZONE_ID           | zone123    | zone123    |
      | CLOUDFLARE_ZONE_ID           |            | (unset)    |
      | CLOUDFLARE_CACHE_PURGE_TOKEN | test-token | test-token |
      | CLOUDFLARE_CACHE_PURGE_TOKEN |            | (unset)    |

  Scenario Outline: A zone id that is not letters and digits stops start-up, without being repeated (Git Issue #49)
    Given the environment variable "CLOUDFLARE_ZONE_ID" is set to "<value>"
    When the configuration is loaded
    Then loading should fail with a message mentioning "CLOUDFLARE_ZONE_ID"
    And the failure should not repeat "<value>"

    Examples:
      | value          |
      | ../../user     |
      | zone123/purge  |
      | zone 123       |
      | zone123?x=1    |

  Scenario: A CDN purge setting loses the space around it (Git Issue #49)
    Given the environment variable "CLOUDFLARE_CACHE_PURGE_TOKEN" is set to "  test-token  "
    When the configuration is loaded
    Then the CDN purge setting "CLOUDFLARE_CACHE_PURGE_TOKEN" should be "test-token"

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
      | https://cms-api.example.org/?x=1 |
      | https://cms-api.example.org/#top |
      | https://user:pw@cms-api.example.org |

  Scenario Outline: Firebase auth reads its web settings, with an optional tenant (spec 012)
    Given the environment:
      | name                 | value                       |
      | AUTH_PROVIDER        | firebase                    |
      | FIREBASE_PROJECT_ID  | cl-cms-test                 |
      | FIREBASE_WEB_API_KEY | AIzaTest_key-123            |
      | FIREBASE_AUTH_DOMAIN | cl-cms-test.firebaseapp.com |
      | FIREBASE_TENANT_ID   | <tenant>                    |
    When the configuration is loaded
    Then the Firebase settings should be project "cl-cms-test", API key "AIzaTest_key-123", auth domain "cl-cms-test.firebaseapp.com" and tenant "<read>"

    Examples:
      | tenant       | read      |
      |              |           |
      | cms-abc12    | cms-abc12 |
      |  cms-abc12   | cms-abc12 |

  Scenario Outline: A missing or invalid Firebase setting stops Firebase auth, naming the variable (spec 012)
    Given the environment:
      | name                 | value                       |
      | AUTH_PROVIDER        | firebase                    |
      | FIREBASE_PROJECT_ID  | cl-cms-test                 |
      | FIREBASE_WEB_API_KEY | AIzaTest_key-123            |
      | FIREBASE_AUTH_DOMAIN | cl-cms-test.firebaseapp.com |
      | <name>               | <value>                     |
    When the configuration is loaded
    Then loading should fail with a message mentioning "<name>" and "<reason>"

    Examples:
      | name                 | value                               | reason                               |
      | FIREBASE_PROJECT_ID  |                                     | required when AUTH_PROVIDER=firebase |
      | FIREBASE_WEB_API_KEY |                                     | required when AUTH_PROVIDER=firebase |
      | FIREBASE_AUTH_DOMAIN |                                     | required when AUTH_PROVIDER=firebase |
      | FIREBASE_PROJECT_ID  | CL CMS                              | must be a Firebase project id        |
      | FIREBASE_WEB_API_KEY | key with spaces                     | must be the web API key              |
      | FIREBASE_AUTH_DOMAIN | https://cl-cms-test.firebaseapp.com | must be a host name                  |
      | FIREBASE_TENANT_ID   | cms tenant                          | must be a tenant id                  |

  Scenario: Firebase auth without its settings at all names the first missing one (spec 012)
    Given the environment variable "AUTH_PROVIDER" is set to "firebase"
    When the configuration is loaded
    Then loading should fail with a message mentioning "FIREBASE_PROJECT_ID"

  Scenario: Firebase auth in production needs no ALLOW_MOCK_AUTH (spec 012)
    Given the environment:
      | name                 | value                       |
      | AUTH_PROVIDER        | firebase                    |
      | FIREBASE_PROJECT_ID  | cl-cms-test                 |
      | FIREBASE_WEB_API_KEY | AIzaTest_key-123            |
      | FIREBASE_AUTH_DOMAIN | cl-cms-test.firebaseapp.com |
      | NODE_ENV             | production                  |
      | MCP_ENABLED          | true                        |
    When the configuration is loaded
    Then the environment should be "production"

  Scenario: Mock auth does not read the Firebase settings (spec 012)
    Given the environment:
      | name                 | value        |
      | AUTH_PROVIDER        | mock         |
      | FIREBASE_PROJECT_ID  | NOT VALID    |
      | FIREBASE_AUTH_DOMAIN | https://x/y  |
    When the configuration is loaded
    Then there should be no Firebase settings

  Scenario: Postgres mode reaches Cloud SQL through the connector as the IAM user (spec 013)
    Given the environment:
      | name                      | value                                  |
      | DATA_SOURCE               | postgres                               |
      | CLOUD_SQL_CONNECTION_NAME | cl-cms-test:us-central1:cl-cms-test-pg |
      | DB_IAM_USER               | cl-cms-api-runtime@cl-cms-test.iam     |
      | DB_NAME                   | cms                                    |
    When the configuration is loaded
    Then the database settings should be the Cloud SQL instance "cl-cms-test:us-central1:cl-cms-test-pg" as "cl-cms-api-runtime@cl-cms-test.iam" on "cms" over "PUBLIC" with a pool of 8

  Scenario: The connector's IP type and the pool can be set (spec 013)
    Given the environment:
      | name                      | value                                  |
      | DATA_SOURCE               | postgres                               |
      | CLOUD_SQL_CONNECTION_NAME | cl-cms-test:us-central1:cl-cms-test-pg |
      | DB_IAM_USER               | cl-cms-api-runtime@cl-cms-test.iam     |
      | DB_NAME                   | cms                                    |
      | CLOUD_SQL_IP_TYPE         | PRIVATE                                |
      | PG_POOL_MAX               | 4                                      |
      | DATABASE_URL              |                                        |
    When the configuration is loaded
    Then the database settings should be the Cloud SQL instance "cl-cms-test:us-central1:cl-cms-test-pg" as "cl-cms-api-runtime@cl-cms-test.iam" on "cms" over "PRIVATE" with a pool of 4

  Scenario Outline: A missing or invalid Cloud SQL setting stops Postgres mode, naming the variable (spec 013)
    Given the environment:
      | name                      | value                                  |
      | DATA_SOURCE               | postgres                               |
      | CLOUD_SQL_CONNECTION_NAME | cl-cms-test:us-central1:cl-cms-test-pg |
      | DB_IAM_USER               | cl-cms-api-runtime@cl-cms-test.iam     |
      | DB_NAME                   | cms                                    |
      | <name>                    | <value>                                |
    When the configuration is loaded
    Then loading should fail with a message mentioning "<name>" and "<reason>"

    Examples:
      | name                      | value                                               | reason                                         |
      | DB_IAM_USER               |                                                     | required when CLOUD_SQL_CONNECTION_NAME is set |
      | DB_NAME                   |                                                     | required when CLOUD_SQL_CONNECTION_NAME is set |
      | DB_IAM_USER               | cl-cms-api-runtime@cl-cms-test.iam.gserviceaccount.com | drop ".gserviceaccount.com"                 |
      | DB_NAME                   | cms; drop                                           | letters, digits                                |
      | CLOUD_SQL_CONNECTION_NAME | cl-cms-test-pg                                      | project:region:instance                        |
      | CLOUD_SQL_IP_TYPE         | public                                              | CLOUD_SQL_IP_TYPE                              |
      | DATABASE_URL              | postgres://cms:cms@localhost:5432/cms               | one way to connect                             |

  Scenario: Mock mode does not read the Cloud SQL settings (spec 013)
    Given the environment:
      | name                      | value     |
      | DATA_SOURCE               | mock      |
      | CLOUD_SQL_CONNECTION_NAME | not valid |
      | DB_IAM_USER               |           |
    When the configuration is loaded
    Then there should be no database settings

  Scenario Outline: CMS_DEPLOYMENT with surrounding whitespace stops start-up (QA 012)
    Given the environment variable "CMS_DEPLOYMENT" is set to "<value>"
    When the configuration is loaded
    Then loading should fail with a message mentioning "CMS_DEPLOYMENT"

    Examples:
      | value  |
      |  test  |

  Scenario Outline: CMS_DEPLOYMENT must be a safe name, never "none" (spec 016 T015)
    Given the environment variable "CMS_DEPLOYMENT" is exactly "<value>"
    When the configuration is loaded
    Then loading should fail with a message mentioning "CMS_DEPLOYMENT"
    And the message should mention "<reason>"

    Examples:
      | value                             | reason                                   |
      | none                              | must not be "none"                       |
      | Test                              | a lower-case letter, then up to 31       |
      | te st                             | a lower-case letter, then up to 31       |
      | 1test                             | a lower-case letter, then up to 31       |
      | -test                             | a lower-case letter, then up to 31       |
      | test_1                            | a lower-case letter, then up to 31       |
      | test\nhead: x                     | a lower-case letter, then up to 31       |
      | abcdefghijklmnopqrstuvwxyz0123456 | a lower-case letter, then up to 31       |

  Scenario Outline: Safe CMS_DEPLOYMENT names load as they are (spec 016 T015)
    Given the environment variable "CMS_DEPLOYMENT" is exactly "<value>"
    When the configuration is loaded
    Then CMS_DEPLOYMENT should be "<value>"

    Examples:
      | value                            |
      | test                             |
      | production                       |
      | pr-7                             |
      | a                                |
      | abcdefghijklmnopqrstuvwxyz012345 |

  Scenario Outline: The database password can come from a file, so it never sits in the environment (spec 015)
    Given a password file holding "<content>"
    And the environment with DATABASE_URL "postgres://cms@postgres:5432/cms" and DATABASE_PASSWORD_FILE naming that file
    When the configuration is loaded
    Then the database URL should carry the password "<password>" for user "cms" on "postgres:5432/cms"
    And the database scripts should read the same password

    Examples:
      | content              | password         |
      | s3cret               | s3cret           |
      | s3cret<LF>           | s3cret           |
      | s3cret<CRLF>         | s3cret           |
      | p@ss:w/rd%#?&= x     | p@ss:w/rd%#?&= x |

  Scenario Outline: An unusable password file stops start-up, naming the variable, never the password (spec 015)
    Given a password file holding "<content>"
    And the environment with DATABASE_URL "<url>" and DATABASE_PASSWORD_FILE <file>
    When the configuration is loaded
    Then loading should fail with a message mentioning "DATABASE_PASSWORD_FILE" and "<reason>"
    And the message should not contain "hunter2"

    Examples:
      | content | url                                   | file               | reason                         |
      | hunter2 | postgres://cms@postgres:5432/cms      | naming a missing file | cannot be read              |
      |         | postgres://cms@postgres:5432/cms      | naming that file   | is empty                       |
      | hunter2 | postgres://cms:other@postgres:5432/cms | naming that file  | DATABASE_URL has a password    |

  Scenario: A malformed DATABASE_URL next to the password file is refused naming DATABASE_URL (spec 015 T009)
    Given a password file holding "hunter2"
    And the environment with DATABASE_URL "postgres://cms@ho st:5432/cms" and DATABASE_PASSWORD_FILE naming that file
    When the configuration is loaded
    Then loading should fail with a message mentioning "DATABASE_URL" and "is not a valid URL"
    And the message should not contain "hunter2"

  Scenario: The password file does not go with the Cloud SQL connector (spec 015)
    Given a password file holding "hunter2"
    And the Cloud SQL settings with DATABASE_PASSWORD_FILE naming that file
    When the configuration is loaded
    Then loading should fail with a message mentioning "DATABASE_PASSWORD_FILE" and "Cloud SQL"

  Scenario: The MCP endpoint is on by default outside production, with default rate limits (spec 021 FR-035)
    Given the environment variable "NODE_ENV" is set to "development"
    When the configuration is loaded
    Then MCP should be enabled with rate limits 120 and 30

  Scenario: MCP can be turned off
    Given the environment variable "MCP_ENABLED" is set to "false"
    When the configuration is loaded
    Then MCP should be disabled

  Scenario: MCP_ENABLED is required in production (spec 021 FR-035)
    Given the environment variables "NODE_ENV=production" and "ALLOW_MOCK_AUTH=true"
    When the configuration is loaded
    Then loading should fail with a message mentioning "MCP_ENABLED"

  Scenario: Production with MCP_ENABLED set loads
    Given the environment:
      | name           | value |
      | NODE_ENV       | production |
      | ALLOW_MOCK_AUTH | true |
      | MCP_ENABLED    | true |
      | MCP_RATE_MAX   | 50   |
      | MCP_WRITE_RATE_MAX | 5 |
    When the configuration is loaded
    Then MCP should be enabled with rate limits 50 and 5

  Scenario Outline: A bad MCP setting is refused naming the variable
    Given the environment variable "<name>" is set to "<value>"
    When the configuration is loaded
    Then loading should fail with a message mentioning "<name>"

    Examples:
      | name               | value |
      | MCP_ENABLED        | maybe |
      | MCP_RATE_MAX       | 0     |
      | MCP_RATE_MAX       | -3    |
      | MCP_RATE_MAX       | many  |
      | MCP_WRITE_RATE_MAX | 0     |
      | MCP_WRITE_RATE_MAX | 1.5   |
      | MCP_UPSERT_CONCURRENCY | 0     |
      | MCP_UPSERT_CONCURRENCY | 1.5   |
      | MCP_UPSERT_CONCURRENCY | many  |
      | MCP_MAX_RESULT_BYTES | 0     |
      | MCP_MAX_RESULT_BYTES | 1.5   |
      | MCP_MAX_RESULT_BYTES | many  |

  Scenario Outline: The MCP result limit defaults to 256 KB and can be set (CLT-158)
    Given the environment variable "<name>" is set to "<value>"
    When the configuration is loaded
    Then the MCP result limit should be <limit>

    Examples:
      | name                 | value       | limit  |
      | NODE_ENV             | development | 262144 |
      | MCP_MAX_RESULT_BYTES | 4096        | 4096   |

  Scenario: The library import concurrency defaults to 1 and can be set
    Given the environment variable "MCP_UPSERT_CONCURRENCY" is set to "2"
    When the configuration is loaded
    Then the MCP import concurrency should be 2

  Scenario: The library import concurrency fits the database pool
    Given the environment:
      | name                   | value                              |
      | DATA_SOURCE            | postgres                           |
      | DATABASE_URL           | postgresql://cms:cms@127.0.0.1/cms |
      | PG_POOL_MAX            | 5                                  |
      | MCP_UPSERT_CONCURRENCY | 2                                  |
    When the configuration is loaded
    Then the MCP import concurrency should be 2

  Scenario Outline: A library import concurrency that could starve the pool stops start-up
    Given the environment:
      | name                   | value                              |
      | DATA_SOURCE            | postgres                           |
      | DATABASE_URL           | postgresql://cms:cms@127.0.0.1/cms |
      | PG_POOL_MAX            | <pool>                             |
      | MCP_UPSERT_CONCURRENCY | <concurrency>                      |
    When the configuration is loaded
    Then loading should fail with a message mentioning "MCP_UPSERT_CONCURRENCY"

    Examples:
      | pool | concurrency |
      | 2    | 1           |
      | 4    | 2           |
      | 3    | 3           |

  Scenario Outline: A pool that fits the library imports with nothing to spare starts with one warning (CLT-163)
    Given the environment:
      | name                   | value                              |
      | DATA_SOURCE            | postgres                           |
      | DATABASE_URL           | postgresql://cms:cms@127.0.0.1/cms |
      | PG_POOL_MAX            | <pool>                             |
      | MCP_UPSERT_CONCURRENCY | <concurrency>                      |
    When the server starts with these settings
    Then it should log one warning naming PG_POOL_MAX <pool>, MCP_UPSERT_CONCURRENCY <concurrency> and the recommended <recommended>

    Examples:
      | pool | concurrency | recommended |
      | 3    | 1           | 4           |
      | 5    | 2           | 6           |

  Scenario: PG_POOL_MAX 3 with the default import concurrency still starts, with the warning (CLT-163)
    Given the environment:
      | name         | value                              |
      | DATA_SOURCE  | postgres                           |
      | DATABASE_URL | postgresql://cms:cms@127.0.0.1/cms |
      | PG_POOL_MAX  | 3                                  |
    When the server starts with these settings
    Then it should log one warning naming PG_POOL_MAX 3, MCP_UPSERT_CONCURRENCY 1 and the recommended 4

  Scenario Outline: A pool with room to spare, or mock mode, starts without a warning (CLT-163)
    Given the environment:
      | name                   | value                              |
      | DATA_SOURCE            | <source>                           |
      | DATABASE_URL           | postgresql://cms:cms@127.0.0.1/cms |
      | PG_POOL_MAX            | <pool>                             |
      | MCP_UPSERT_CONCURRENCY | <concurrency>                      |
    When the server starts with these settings
    Then it should log no warning

    Examples:
      | source   | pool | concurrency |
      | postgres | 4    | 1           |
      | postgres | 8    | 1           |
      | postgres | 6    | 2           |
      | mock     | 3    | 1           |

  # Public content bucket (spec 027, CLT-203) -----------------------------------------------------------------------

  Scenario: Without a driver, content goes to the fixed local folder and no content setting is needed (spec 027)
    Given an empty environment
    When the configuration is loaded
    Then the content settings should be unset
    And the content store should be the local folder "data/content" with no public base

  Scenario Outline: The gcs driver refuses missing or mismatched content settings, naming the variable (spec 027)
    Given the object store driver "gcs" with uploads bucket "<uploads>", content bucket "<bucket>" and public base "<base>"
    When the configuration is loaded
    Then loading should fail with a message mentioning "<variable>" and "<reason>"

    Examples:
      | uploads             | bucket              | base                                                       | variable                | reason                  |
      | cl-cms-test-uploads |                     | https://storage.googleapis.com/cl-cms-test-content/         | GCS_CONTENT_BUCKET      | required                |
      | cl-cms-test-uploads | cl-cms-test-content |                                                            | CONTENT_PUBLIC_BASE_URL | required                |
      | cl-cms-test-uploads | cl-cms-test-uploads | https://storage.googleapis.com/cl-cms-test-uploads/         | GCS_CONTENT_BUCKET      | uploads bucket          |
      | cl-cms-test-uploads | cl-cms-test-content | http://storage.googleapis.com/cl-cms-test-content/          | CONTENT_PUBLIC_BASE_URL | https                   |
      | cl-cms-test-uploads | cl-cms-test-content | not a url                                                  | CONTENT_PUBLIC_BASE_URL | absolute http(s) URL    |
      | cl-cms-test-uploads | cl-cms-test-content | https://storage.googleapis.com/cl-cms-test-content/?x=1     | CONTENT_PUBLIC_BASE_URL | without query           |
      | cl-cms-test-uploads | cl-cms-test-content | https://storage.googleapis.com/cl-cms-test-content/#a       | CONTENT_PUBLIC_BASE_URL | without query           |
      | cl-cms-test-uploads | cl-cms-test-content | https://storage.cloud.google.com/cl-cms-test-content/       | CONTENT_PUBLIC_BASE_URL | storage.cloud.google.com |
      | cl-cms-test-uploads | cl-cms-test-content | https://storage.googleapis.com/cl-cms-prod-content/         | CONTENT_PUBLIC_BASE_URL | cl-cms-test-content     |
      | cl-cms-test-uploads | cl-cms-test-content | https://storage.googleapis.com/cl-cms-test-content/static/  | CONTENT_PUBLIC_BASE_URL | cl-cms-test-content     |
      | cl-cms-test-uploads | cl-cms-test-content | https://storage.googleapis.com./cl-cms-prod-content/        | CONTENT_PUBLIC_BASE_URL | cl-cms-test-content     |
      | cl-cms-test-uploads | cl-cms-test-content | https://storage.cloud.google.com./cl-cms-test-content/      | CONTENT_PUBLIC_BASE_URL | storage.cloud.google.com |
      | cl-cms-test-uploads | cl-cms-test-content | https://user:pw@storage.googleapis.com/cl-cms-test-content/ | CONTENT_PUBLIC_BASE_URL | user name or password   |

  Scenario Outline: The gcs driver loads consistent content settings, the base with exactly one trailing slash (spec 027)
    Given the object store driver "gcs" with uploads bucket "cl-cms-test-uploads", content bucket "<bucket>" and public base "<base>"
    When the configuration is loaded
    Then the content store should be the bucket "<bucket>" with the public base "<read>"

    Examples:
      | bucket              | base                                                  | read                                                 |
      | cl-cms-test-content | https://storage.googleapis.com/cl-cms-test-content/   | https://storage.googleapis.com/cl-cms-test-content/  |
      | cl-cms-test-content | https://storage.googleapis.com/cl-cms-test-content    | https://storage.googleapis.com/cl-cms-test-content/  |
      | cl-cms-test-content | https://storage.googleapis.com/cl-cms-test-content/// | https://storage.googleapis.com/cl-cms-test-content/  |
      | cl-cms-test-content | https://cdn.example.org/content                       | https://cdn.example.org/content/                     |
      | cl-cms-test-content | HTTPS://Storage.GoogleAPIs.com:443/cl-cms-test-content | https://storage.googleapis.com/cl-cms-test-content/ |
      | cl-cms-test-content | https://cdn.example.org/a/../content                  | https://cdn.example.org/content/                     |

  Scenario Outline: The local driver ignores the content bucket and only checks a public base that is set (spec 027)
    Given the object store driver "local" with uploads bucket "", content bucket "<bucket>" and public base "<base>"
    When the configuration is loaded
    Then the content store should be the local folder "data/content" with the public base "<read>"

    Examples:
      | bucket | base                       | read                        |
      | x      |                            |                             |
      |        | http://localhost:5710/c    | http://localhost:5710/c/    |

  Scenario: The local driver refuses a public base that is not an http(s) URL (spec 027)
    Given the object store driver "local" with uploads bucket "", content bucket "" and public base "ftp://x/"
    When the configuration is loaded
    Then loading should fail with a message mentioning "CONTENT_PUBLIC_BASE_URL" and "absolute http(s) URL"

  Scenario: The local driver refuses a public base with a user name or password (spec 027, QA T004)
    Given the object store driver "local" with uploads bucket "", content bucket "" and public base "https://user@cdn.example.org/"
    When the configuration is loaded
    Then loading should fail with a message mentioning "CONTENT_PUBLIC_BASE_URL" and "user name or password"

  Scenario: The content store settings refuse a gcs configuration without its bucket (spec 027)
    Given loaded settings with the gcs driver and no content bucket
    When the content store settings are taken from them
    Then that should fail with a message mentioning "GCS_CONTENT_BUCKET"

  Scenario: The db scripts' object store check does not need the content settings (spec 027)
    Given the environment:
      | name                | value               |
      | OBJECT_STORE_DRIVER | gcs                 |
      | GCS_CMS_BUCKET      | cl-cms-test-uploads |
    When the object store settings alone are loaded
    Then the object store should be the bucket "cl-cms-test-uploads"

  Scenario: The db scripts load the content store and the pack limits alone (spec 034)
    Given the environment:
      | name                | value               |
      | OBJECT_STORE_DRIVER | gcs                 |
      | GCS_CMS_BUCKET      | cl-cms-test-uploads |
      | GCS_CONTENT_BUCKET  | cl-cms-test-content |
      | CONTENT_PUBLIC_BASE_URL | https://storage.googleapis.com/cl-cms-test-content/ |
      | PACK_MAX_FILES      | 10                  |
    When the content store settings and the pack limits alone are loaded
    Then the content store should be "gcs cl-cms-test-content" and the pack limits 10 files and 314572800 bytes

  Scenario: The db scripts' content store is the local folder with the local driver (spec 034)
    Given the environment:
      | name                | value |
      | OBJECT_STORE_DRIVER | local |
    When the content store settings and the pack limits alone are loaded
    Then the content store should be "local data/content" and the pack limits 2000 files and 314572800 bytes

  Scenario Outline: The db scripts refuse bad content store or pack limit settings (spec 034)
    Given the environment:
      | name   | value   |
      | <name> | <value> |
    When the content store settings and the pack limits alone are loaded
    Then that should fail with a message mentioning "<message>"

    Examples:
      | name                | value | message             |
      | OBJECT_STORE_DRIVER | gcs   | GCS_CONTENT_BUCKET  |
      | OBJECT_STORE_DRIVER | s3    | OBJECT_STORE_DRIVER |
      | PACK_MAX_BYTES      | 0     | PACK_MAX_BYTES      |

  Scenario Outline: The db scripts' content store is checked as the API checks it (code review, T009)
    Given the environment:
      | name                    | value                     |
      | OBJECT_STORE_DRIVER     | gcs                       |
      | GCS_CMS_BUCKET          | cl-cms-test-uploads       |
      | GCS_CONTENT_BUCKET      | <content>                 |
      | CONTENT_PUBLIC_BASE_URL | <base>                    |
    When the content store settings and the pack limits alone are loaded
    Then that should fail with a message mentioning "<message>"

    Examples:
      | content             | base                                                | message                        |
      | cl-cms-test-uploads | https://storage.googleapis.com/cl-cms-test-uploads/ | must not be the uploads bucket |
      | cl-cms-test-content | http://cdn.example.org/                             | must be https                  |

  Scenario: The pack limits default to 2000 files and 300 MiB (spec 028)
    When the configuration is loaded
    Then the pack limits should be 2000 files and 314572800 bytes

  Scenario: The pack file limit can be raised (spec 028)
    Given the environment variable "PACK_MAX_FILES" is set to "10"
    When the configuration is loaded
    Then the pack limits should be 10 files and 314572800 bytes

  Scenario Outline: A bad pack limit is refused naming the variable (spec 028)
    Given the environment variable "<name>" is set to "<value>"
    When the configuration is loaded
    Then loading should fail with a message mentioning "<name>"

    Examples:
      | name           | value |
      | PACK_MAX_FILES | 0     |
      | PACK_MAX_FILES | -1    |
      | PACK_MAX_FILES | abc   |
      | PACK_MAX_BYTES | 0     |
      | PACK_MAX_BYTES | 1.5   |
