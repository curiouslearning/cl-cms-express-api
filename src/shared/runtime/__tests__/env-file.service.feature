Feature: Loading an env file
  The server reads `.env` (or ENV_FILE) when present; the real environment always wins.

  Scenario: Values from the file are used
    Given an env file containing "PORT=4123"
    When the env file is loaded into an empty environment
    Then the environment should have "PORT" = "4123"
    And the loaded configuration should use port 4123

  Scenario: The real environment wins over the file
    Given an env file containing "PORT=4123"
    When the env file is loaded into an environment with "PORT" = "5000"
    Then the environment should have "PORT" = "5000"

  Scenario: A missing file changes nothing
    When a missing env file is loaded into an empty environment
    Then the environment should be empty
    And the loaded configuration should use port 5713

  Scenario: Comments and lines that do not parse are ignored
    Given an env file containing "# a comment|LOG_LEVEL=warn|this line is not an assignment"
    When the env file is loaded into an empty environment
    Then the environment should have "LOG_LEVEL" = "warn"
    And the environment should have only 1 variable

  Scenario: Cloud SQL settings in the real environment make the file's DATABASE_URL yield (spec 013)
    Given an env file containing "DATABASE_URL=postgres://cms:cms@localhost:5432/cms|LOG_LEVEL=warn|DB_NAME=cms"
    When the env file is loaded into an environment with "CLOUD_SQL_CONNECTION_NAME" = "cl-cms-test:us-central1:cl-cms-test-pg"
    Then the environment should not have "DATABASE_URL"
    And the environment should have "LOG_LEVEL" = "warn"
    And the environment should have "DB_NAME" = "cms"

  Scenario: A DATABASE_URL in the real environment makes the file's Cloud SQL settings yield (spec 013)
    Given an env file containing "CLOUD_SQL_CONNECTION_NAME=p:r:i|DB_IAM_USER=sa@p.iam|DB_NAME=cms|CLOUD_SQL_IP_TYPE=PRIVATE|LOG_LEVEL=warn"
    When the env file is loaded into an environment with "DATABASE_URL" = "postgres://cms:cms@localhost:5432/cms"
    Then the environment should not have "CLOUD_SQL_CONNECTION_NAME"
    And the environment should not have "DB_IAM_USER"
    And the environment should not have "DB_NAME"
    And the environment should not have "CLOUD_SQL_IP_TYPE"
    And the environment should have "LOG_LEVEL" = "warn"

  Scenario: An empty value in the real environment chooses nothing
    Given an env file containing "DATABASE_URL=postgres://cms:cms@localhost:5432/cms"
    When the env file is loaded into an environment with "CLOUD_SQL_CONNECTION_NAME" = ""
    Then the environment should have "DATABASE_URL" = "postgres://cms:cms@localhost:5432/cms"

  Scenario: The local .env.example plus the Cloud SQL settings from the shell load as a Cloud SQL target
    Given the committed .env.example as the env file
    When the env file is loaded into an environment with the Cloud SQL settings "cl-cms-test:us-central1:cl-cms-test-pg", "cl-cms-api-runtime@cl-cms-test.iam" and "cms"
    Then the loaded database settings should be the Cloud SQL instance "cl-cms-test:us-central1:cl-cms-test-pg"
