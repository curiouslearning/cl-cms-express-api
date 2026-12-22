Feature: A database problem at start-up is explained in one line
  The server cannot serve without its database. Instead of a stack trace it says what failed and what to do.

  Scenario Outline: Known Postgres and network errors get a hint
    When the start-up fails with the error code "<code>" and the message "<message>"
    Then the explanation should contain "<hint>"
    And the explanation should not contain "s3cret"

    Examples:
      | code         | message                                      | hint                                                    |
      | 42P01        | relation "manifests" does not exist          | the database schema is missing; run "npm run db:migrate" |
      | 3D000        | database "cms" does not exist                | database "cms" does not exist                           |
      | 28P01        | password authentication failed for user cms  | Postgres refused the credentials in DATABASE_URL        |
      | 28000        | no pg_hba.conf entry for host                | Postgres refused the credentials in DATABASE_URL        |
      | ECONNREFUSED | connect ECONNREFUSED 127.0.0.1:5432          | cannot reach Postgres at db.example.org:6543 (ECONNREFUSED); is it running? |
      | ENOTFOUND    | getaddrinfo ENOTFOUND db.example.org         | cannot reach Postgres at db.example.org:6543 (ENOTFOUND)  |
      | ETIMEDOUT    | connect ETIMEDOUT                            | cannot reach Postgres at db.example.org:6543 (ETIMEDOUT)  |

  Scenario Outline: With the password from DATABASE_PASSWORD_FILE a refused login names the file (spec 015 T010)
    When the start-up with the password from the file "/run/secrets/postgres_password" fails with the error code "<code>" and the message "<message>"
    Then the explanation should contain "Postgres refused the user in DATABASE_URL with the password in DATABASE_PASSWORD_FILE (/run/secrets/postgres_password)"
    And the explanation should not contain "credentials in DATABASE_URL"
    And the explanation should not contain "s3cret"

    Examples:
      | code  | message                                     |
      | 28P01 | password authentication failed for user cms |
      | 28000 | no pg_hba.conf entry for host               |

  Scenario: The original error is found inside the query error that wraps it
    When the start-up fails with a query error wrapping the code "42P01"
    Then the explanation should contain "npm run db:migrate"

  Scenario Outline: A connect timeout is explained as one and quotes pg's message (spec 015 T008)
    When the start-up fails with a query error wrapping the message "<message>"
    Then the explanation should contain "Postgres at db.example.org:6543 did not answer within PG_POOL_CONNECT_TIMEOUT_MS"
    And the explanation should contain "(<message>)"
    And the explanation should not contain "s3cret"

    Examples:
      | message                                          |
      | timeout exceeded when trying to connect          |
      | Connection terminated due to connection timeout  |

  Scenario: On Cloud SQL a connect timeout names the instance (spec 015 T008)
    When the start-up on Cloud SQL fails with the message "Connection terminated due to connection timeout"
    Then the explanation should contain "Cloud SQL instance cl-cms-test:us-central1:cl-cms-test-pg did not answer within PG_POOL_CONNECT_TIMEOUT_MS"
    And the explanation should contain "(Connection terminated due to connection timeout)"

  Scenario: An unknown error keeps its own message
    When the start-up fails with the error code "XX000" and the message "something odd"
    Then the explanation should contain "database error: something odd"

  Scenario: A value that is not an error is still explained
    When the start-up fails with the value "boom"
    Then the explanation should contain "database error: boom"

  Scenario Outline: Only the database's own failures get the database hint (Git Issue #152)
    When a db command fails with <failure>
    Then the failure should be the database's: <answer>

    Examples:
      | failure                                                                      | answer |
      | an error with the code "42P01"                                               | yes    |
      | an error with the code "XX000"                                               | yes    |
      | an error with the code "ECONNREFUSED"                                        | yes    |
      | a query error wrapping the code "23505"                                      | yes    |
      | a query error wrapping the message "timeout exceeded when trying to connect" | yes    |
      | drizzle's query error around a connection closed without a code              | yes    |
      | an error with the code "EACCES"                                              | no     |
      | an error with the code "ENOENT"                                              | no     |
      | an error with the code "EPERM"                                               | no     |
      | an error with the code "ERR_INVALID_ARG_TYPE"                                | no     |
      | an error wrapping an error with the code "ENOENT"                            | no     |
      | an error wrapping an error with no code                                      | no     |
      | the value "boom"                                                             | no     |

  Scenario Outline: On Cloud SQL the explanation names the instance and the IAM user (spec 013)
    When the start-up on Cloud SQL fails with the error code "<code>" and the message "<message>"
    Then the explanation should contain "<hint>"
    And the explanation should not contain "DATABASE_URL"

    Examples:
      | code         | message                                     | hint                                                                                     |
      | 28P01        | password authentication failed for user x  | Cloud SQL refused the IAM user cl-cms-api-runtime@cl-cms-test.iam                        |
      | 42P01        | relation "manifests" does not exist         | database cms on Cloud SQL instance cl-cms-test:us-central1:cl-cms-test-pg                |
      | ETIMEDOUT    | connect ETIMEDOUT                           | cannot reach Cloud SQL instance cl-cms-test:us-central1:cl-cms-test-pg (ETIMEDOUT)       |
      | XX000        | Cloud SQL connector could not open instance | database error: Cloud SQL connector could not open instance                              |

  Scenario Outline: Start-up marks the database with its deployment, and a failed mark is only a warning (spec 015 T004)
    When the server prepares its database with CMS_DEPLOYMENT "<deployment>" and marking <outcome>
    Then the database should <marked>
    And <warnings> warning "could not mark the database with its deployment" should have been logged

    Examples:
      | deployment | outcome  | marked                          | warnings |
      | test       | succeeds | have been marked "test"         | 0        |
      |            | succeeds | not have been marked            | 0        |
      | test       | fails    | have been marked "test"         | 1        |
