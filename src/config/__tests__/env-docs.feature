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

  Scenario: DATABASE_URL is documented as planned for Postgres, not read today
    Then "DATABASE_URL" should be a commented-out line in ".env.example"
    And "DATABASE_URL" should not be a variable the server reads

  Scenario: Nothing active in .env.example is unread
    Then every active line in ".env.example" should be a variable the server reads

  Scenario: Planned variables are listed but never carry values
    Then every commented-out variable in ".env.example" should be listed in "env.README.md"
    And no commented-out variable in ".env.example" should have a value
    And the planned variables should include the POC backends
      | name                                  |
      | PG_POOL_MAX                           |
      | GOOGLE_CLIENT_ID                      |
      | GOOGLE_CLIENT_SECRET                  |
      | SESSION_SECRET                        |
      | GCS_CMS_BUCKET                        |
      | CLOUDFLARE_ACCOUNT_ID                 |
      | CLOUDFLARE_R2_ACCESS_KEY_ID           |
      | CLOUDFLARE_R2_SECRET_ACCESS_KEY       |
      | PUBLIC_BUCKET_NAME                    |
      | CLOUDFLARE_ZONE_ID                    |
      | CLOUDFLARE_CACHE_PURGE_TOKEN          |
      | PUBLIC_API_BASE                       |
      | CMS_BUCKET_BASE_URL                   |
      | GCP_PROJECT_ID                        |
      | CLOUD_SQL_CONNECTION_NAME             |

  Scenario: Every active variable is fully annotated
    Then every active line in ".env.example" should be preceded by its purpose, required, default, example and secret notes
