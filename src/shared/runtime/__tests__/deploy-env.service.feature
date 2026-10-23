Feature: Deploy env files and the mock sign-in safety check
  Cloud Run gets its whole runtime configuration from `deploy/<env>.env.yaml` (`--env-vars-file`). Before every
  deploy, `scripts/ci/check-deploy-env.sh` checks the file: mock sign-in only on a private service, never in prod.

  Scenario Outline: An env file only sets variables the API reads, as quoted strings
    Given the deploy env file "<file>"
    Then every line should be blank, a comment or KEY: "value"
    And every key should be a variable the API reads
    And it should not set "PORT"

    Examples:
      | file                 |
      | deploy/test.env.yaml |
      | deploy/prod.env.yaml |

  Scenario: The test settings start the API in the mock phase
    Given the deploy env file "deploy/test.env.yaml"
    Then the API should start with it and read
      | variable            | value                                |
      | NODE_ENV            | production                           |
      | TRUST_PROXY         | 1                                    |
      | SHUTDOWN_TIMEOUT_MS | 8000                                 |
      | LOG_LEVEL           | info                                 |
      | CORS_ORIGINS        | https://cms-test.curiouslearning.net |
      | DATA_SOURCE         | mock                                 |
      | AUTH_PROVIDER       | mock                                 |
      | ALLOW_MOCK_AUTH     | true                                 |
      | CMS_DEPLOYMENT      | test                                 |

  Scenario: The test service keeps a small pool on the shared Cloud SQL instance (spec 013 T007)
    Given the deploy env file "deploy/test.env.yaml"
    Then it should set "PG_POOL_MAX" to "3"
    And its "PG_POOL_MAX" line replaced by 'PG_POOL_MAX: "4"'
    When the safety check runs for "test" with "private" access
    Then it should pass

  Scenario: The prod settings never start the API with mock sign-in
    Given the deploy env file "deploy/prod.env.yaml"
    Then the API should refuse to start with it
    And it should set "CORS_ORIGINS" to "https://cms-next.curiouslearning.net"
    And it should set "ALLOW_MOCK_AUTH" to "false"
    And it should set "CMS_DEPLOYMENT" to "production"

  Scenario: The committed test file passes for a private test deploy
    Given the deploy env file "deploy/test.env.yaml"
    When the safety check runs for "test" with "private" access
    Then it should pass

  Scenario: Mock sign-in on a public service is refused
    Given the deploy env file "deploy/test.env.yaml"
    When the safety check runs for "test" with "public" access
    Then it should fail saying "must be deployed private"

  Scenario Outline: A prod deploy with mock sign-in is refused whatever the access
    Given the deploy env file "deploy/prod.env.yaml"
    When the safety check runs for "prod" with "<access>" access
    Then it should fail saying "never allowed in prod"

    Examples:
      | access  |
      | public  |
      | private |

  Scenario: A missing AUTH_PROVIDER means mock sign-in, the API's default
    Given the deploy env file "deploy/test.env.yaml"
    And its "AUTH_PROVIDER" line removed
    And its "ALLOW_MOCK_AUTH" line removed
    When the safety check runs for "test" with "public" access
    Then it should fail saying "must be deployed private"

  Scenario: ALLOW_MOCK_AUTH "1" counts as mock sign-in even with another provider
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by 'AUTH_PROVIDER: "firebase"'
    And its "ALLOW_MOCK_AUTH" line replaced by 'ALLOW_MOCK_AUTH: "1"'
    When the safety check runs for "prod" with "public" access
    Then it should fail saying "never allowed in prod"

  Scenario: Without mock sign-in a prod deploy may be public
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by 'AUTH_PROVIDER: "firebase"'
    When the safety check runs for "prod" with "public" access
    Then it should pass

  Scenario Outline: A malformed or unsafe file is refused
    Given the deploy env file "deploy/test.env.yaml"
    And the line '<line>' added
    When the safety check runs for "test" with "private" access
    Then it should fail saying "<message>"

    Examples:
      | line                       | message                  |
      | LOG_LEVEL: "debug"         | duplicate key LOG_LEVEL  |
      | RATE_LIMIT_MAX: 300        | expected KEY: "value"    |
      | export RATE_LIMIT_MAX=300  | expected KEY: "value"    |
      | PORT: "8080"               | PORT is set by Cloud Run |
      | K_SERVICE: "cl-cms-api"    | K_SERVICE is set by Cloud Run |
      | K_ANYTHING: "x"            | K_ANYTHING is set by Cloud Run |
      | RATE_LIMIT_WINDOW: "60"    | RATE_LIMIT_WINDOW is not a variable the API reads |
      | ENV_FILE: ".env.prod"      | ENV_FILE is not a variable the API reads |
      | DATABASE_URL: "postgres://cms:pw@db/cms" | DATABASE_URL is a secret |

  Scenario Outline: Database pool settings may be set in a deploy env file (spec 008)
    Given the deploy env file "deploy/test.env.yaml"
    And the line '<line>' added
    When the safety check runs for "test" with "private" access
    Then it should pass

    Examples:
      | line                                 |
      | PG_POOL_IDLE_MS: "10000"             |
      | PG_POOL_CONNECT_TIMEOUT_MS: "5000"   |

  Scenario Outline: The object store driver and its bucket may be set in a deploy env file (spec 009)
    Given the deploy env file "deploy/test.env.yaml"
    And the line '<line>' added
    When the safety check runs for "test" with "private" access
    Then it should pass

    Examples:
      | line                                 |
      | OBJECT_STORE_DRIVER: "gcs"           |
      | GCS_CMS_BUCKET: "cl-cms-files-test"  |

  Scenario: The public API base may be set in a deploy env file (spec 010)
    Given the deploy env file "deploy/test.env.yaml"
    And the line 'PUBLIC_API_BASE: "https://cms-api-test.example.org"' added
    When the safety check runs for "test" with "private" access
    Then it should pass

  Scenario: A Firebase prod deploy may be public, with its settings in the env file (spec 012)
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by 'AUTH_PROVIDER: "firebase"'
    And the line 'FIREBASE_PROJECT_ID: "crparent-cms"' added
    And the line 'FIREBASE_WEB_API_KEY: "AIzaSyExample-not-real"' added
    And the line 'FIREBASE_AUTH_DOMAIN: "crparent-cms.firebaseapp.com"' added
    And the line 'FIREBASE_TENANT_ID: "cms-a1b2c"' added
    When the safety check runs for "prod" with "public" access
    Then it should pass
    And the API should start with it and read
      | variable      | value    |
      | AUTH_PROVIDER | firebase |

  Scenario: A prod deploy never runs as the test deployment, which seeds test admins (MIGRATION.md M23)
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by 'AUTH_PROVIDER: "firebase"'
    And its "CMS_DEPLOYMENT" line replaced by 'CMS_DEPLOYMENT: "test"'
    When the safety check runs for "prod" with "public" access
    Then it should fail saying "CMS_DEPLOYMENT must be exactly"

  Scenario Outline: A prod deploy accepts CMS_DEPLOYMENT only as exactly "production" (fails closed, QA 012)
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by 'AUTH_PROVIDER: "firebase"'
    And its "CMS_DEPLOYMENT" line replaced by '<line>'
    When the safety check runs for "prod" with "public" access
    Then it should fail saying "CMS_DEPLOYMENT must be exactly"

    Examples:
      | line                       |
      | CMS_DEPLOYMENT: " test"    |
      | CMS_DEPLOYMENT: "test "    |
      | CMS_DEPLOYMENT: "TEST"     |
      | CMS_DEPLOYMENT: "Test"     |
      | CMS_DEPLOYMENT: "test"     |
      | CMS_DEPLOYMENT: "staging"  |
      | CMS_DEPLOYMENT: ""         |

  Scenario: A prod deploy may leave CMS_DEPLOYMENT out
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by 'AUTH_PROVIDER: "firebase"'
    And its "CMS_DEPLOYMENT" line removed
    When the safety check runs for "prod" with "public" access
    Then it should pass

  Scenario: The Cloud SQL connector settings may be set in a deploy env file, without DATABASE_URL (spec 013)
    Given the deploy env file "deploy/test.env.yaml"
    And its "DATA_SOURCE" line replaced by 'DATA_SOURCE: "postgres"'
    And the line 'CLOUD_SQL_CONNECTION_NAME: "cl-cms-test:us-central1:cl-cms-test-pg"' added
    And the line 'DB_IAM_USER: "cl-cms-api-runtime@cl-cms-test.iam"' added
    And the line 'DB_NAME: "cms"' added
    And the line 'CLOUD_SQL_IP_TYPE: "PUBLIC"' added
    When the safety check runs for "test" with "private" access
    Then it should pass
    And the API should start with it and read
      | variable    | value    |
      | DATA_SOURCE | postgres |

  Scenario: The safety check's lists stay in step with the API
    Then the safety check should allow exactly the variables the API reads, except "PORT", "ENV_FILE" and "DATABASE_URL"
    And every sign-in provider the API configuration accepts should be known to the safety check
    And the safety check should only list sign-in providers the session feature defines, with only "mock" as mock sign-in

  Scenario Outline: An unrecognised AUTH_PROVIDER is refused, never read as "off"
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by '<line>'
    When the safety check runs for "prod" with "public" access
    Then it should fail saying "AUTH_PROVIDER must be one of"

    Examples:
      | line                   |
      | AUTH_PROVIDER: "Mock"  |
      | AUTH_PROVIDER: "MOCK"  |
      | AUTH_PROVIDER: " mock" |
      | AUTH_PROVIDER: ""      |
      | AUTH_PROVIDER: "saml"  |
      | AUTH_PROVIDER: "google" |

  Scenario Outline: An unrecognised ALLOW_MOCK_AUTH is refused, never read as "off"
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by 'AUTH_PROVIDER: "firebase"'
    And its "ALLOW_MOCK_AUTH" line replaced by '<line>'
    When the safety check runs for "prod" with "public" access
    Then it should fail saying "ALLOW_MOCK_AUTH must be one of"

    Examples:
      | line                     |
      | ALLOW_MOCK_AUTH: "TRUE"  |
      | ALLOW_MOCK_AUTH: "yes"   |
      | ALLOW_MOCK_AUTH: ""      |
      | ALLOW_MOCK_AUTH: " true" |

  Scenario Outline: ALLOW_MOCK_AUTH off values with a real provider allow a public prod deploy
    Given the deploy env file "deploy/prod.env.yaml"
    And its "AUTH_PROVIDER" line replaced by 'AUTH_PROVIDER: "firebase"'
    And its "ALLOW_MOCK_AUTH" line replaced by '<line>'
    When the safety check runs for "prod" with "public" access
    Then it should pass

    Examples:
      | line                     |
      | ALLOW_MOCK_AUTH: "false" |
      | ALLOW_MOCK_AUTH: "0"     |

  Scenario: NODE_ENV other than production is refused
    Given the deploy env file "deploy/test.env.yaml"
    And its "NODE_ENV" line replaced by 'NODE_ENV: "development"'
    When the safety check runs for "test" with "private" access
    Then it should fail saying "NODE_ENV must be"

  Scenario Outline: Wrong arguments are refused
    Given the deploy env file "deploy/test.env.yaml"
    When the safety check runs for "<env>" with "<access>" access
    Then it should fail saying "usage"

    Examples:
      | env     | access   |
      | staging | private  |
      | test    | internal |
