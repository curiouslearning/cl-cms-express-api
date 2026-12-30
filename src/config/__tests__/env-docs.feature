Feature: Environment documentation stays in step with the code
  `.env.example` and `env.README.md` must document every variable the server reads, and nothing else as "read".

  Background:
    Given the variables the server reads
    And the documented variables in ".env.example" and "env.README.md"

  Scenario: Every variable the server reads is documented
    Then every variable the server reads should be an active line in ".env.example"
    And every variable the server reads should be described in "env.README.md"

  Scenario: Variables read before the schema are documented but commented out
    Then "ENV_FILE" should be a commented-out line in ".env.example"

  Scenario: The Postgres variables and the Cloud SQL connector's are read and documented (specs 008, 013)
    Then "DATABASE_URL" should be a variable the server reads
    And "PG_POOL_MAX" should be a variable the server reads
    And "CLOUD_SQL_CONNECTION_NAME" should be a variable the server reads
    And "DB_IAM_USER" should be a variable the server reads
    And "DB_NAME" should be a variable the server reads
    And "CLOUD_SQL_IP_TYPE" should be a variable the server reads

  Scenario: The documented local setup runs Postgres and the gates in containers, on local-only ports (spec 016 T012)
    Then ".env.example" should set "DATA_SOURCE" to "postgres"
    And ".env.example" should set "DATABASE_URL" to "postgres://cms:cms@localhost:5432/cms"
    And "env.README.md" should mention "postgres:16" and "node:22-bookworm-slim"
    And no line of "env.README.md" or "README.md" should tell to install Postgres natively
    And every host port published in "env.README.md" or "README.md" should be bound to 127.0.0.1
    And the repository should have no Docker Compose file

  Scenario: Nothing active in .env.example is unread
    Then every active line in ".env.example" should be a variable the server reads

  Scenario: Planned variables are listed but never carry values
    Then every commented-out variable in ".env.example" should be listed in "env.README.md"
    And no commented-out variable in ".env.example" should have a value
    And the planned variables should include the POC backends
      | name                                  |
      | GOOGLE_CLIENT_ID                      |
      | GOOGLE_CLIENT_SECRET                  |
      | SESSION_SECRET                        |
      | CLOUDFLARE_ACCOUNT_ID                 |
      | CLOUDFLARE_R2_ACCESS_KEY_ID           |
      | CLOUDFLARE_R2_SECRET_ACCESS_KEY       |
      | PUBLIC_BUCKET_NAME                    |
      | CMS_BUCKET_BASE_URL                   |
      | GCP_PROJECT_ID                        |

  Scenario: The object store driver and the GCS bucket are read and documented (spec 009)
    Then "OBJECT_STORE_DRIVER" should be a variable the server reads
    And "GCS_CMS_BUCKET" should be a variable the server reads
    And ".env.example" should set "OBJECT_STORE_DRIVER" to "local"

  Scenario: FTM_SOURCE_DIR is documented for db:seed:ftm and is not a server variable (spec 009)
    Then "FTM_SOURCE_DIR" should be a commented-out line in ".env.example"
    And "FTM_SOURCE_DIR" should not be a variable the server reads

  Scenario: Every active variable is fully annotated
    Then every active line in ".env.example" should be preceded by its purpose, required, default, example and secret notes

  Scenario: PUBLIC_API_BASE is read and documented (spec 010)
    Then "PUBLIC_API_BASE" should be a variable the server reads

  Scenario: The CDN purge settings are read and documented (Git Issue #49)
    Then "CLOUDFLARE_ZONE_ID" should be a variable the server reads
    And "CLOUDFLARE_CACHE_PURGE_TOKEN" should be a variable the server reads

  Scenario: The content bucket settings are read and documented (spec 027)
    Then "GCS_CONTENT_BUCKET" should be a variable the server reads
    And "CONTENT_PUBLIC_BASE_URL" should be a variable the server reads
    And "CONTENT_STORE_DIR" should not be a variable the server reads
