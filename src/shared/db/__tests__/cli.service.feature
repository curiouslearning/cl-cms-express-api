Feature: Db commands get a context (spec 009)
  Every `npm run db:<command>` entry receives `{ db, objects, env }`: the database, the object store that
  OBJECT_STORE_DRIVER names (only for entries that ask for it) and the environment it was run with. No database is
  contacted in these scenarios.

  Scenario: A command that needs files writes them where the configuration says
    Given a probe command that needs files
    When I run the probe with OBJECT_STORE_DIR set to a scratch directory and PROBE_NOTE set to "hello"
    Then the probe should have seen the note "hello"
    And the scratch directory should hold the probe's file
    And the report should end with "probe wrote probe/file.txt"

  Scenario: A command that needs files is refused before it runs when the GCS driver has no bucket
    Given a probe command that needs files
    When I run the probe with OBJECT_STORE_DRIVER set to "gcs"
    Then it should fail naming "GCS_CMS_BUCKET"
    And the probe should not have run

  Scenario: A command that does not need files runs whatever the object store settings, without an object store
    Given a probe command that does not need files
    When I run the probe with OBJECT_STORE_DRIVER set to "gcs"
    Then the probe should have run
    And touching its object store should have failed

  Scenario: The usage lists the named commands
    When I run the unknown command "drop-everything" against the real command map
    Then it should fail naming "usage: db <migrate|seed|reset"

  Scenario: With the Cloud SQL settings a command goes through the connector as the IAM user (spec 013)
    Given a probe command that does not need files
    When I run the probe on the Cloud SQL instance "cl-cms-test:us-central1:cl-cms-test-pg" as "cl-cms-api-runtime@cl-cms-test.iam" on "cms"
    Then the probe should have run
    And the connector should have been asked for "cl-cms-test:us-central1:cl-cms-test-pg" with IAM auth
    And the report should mention "database cms on Cloud SQL instance cl-cms-test:us-central1:cl-cms-test-pg as cl-cms-api-runtime@cl-cms-test.iam"
    And the connector should have been closed

  Scenario Outline: Commands that only run on a local database refuse a Cloud SQL target (spec 013)
    When I run "<command>" on the Cloud SQL instance "cl-cms-test:us-central1:cl-cms-test-pg" as "cl-cms-api-runtime@cl-cms-test.iam" on "cms"
    Then it should fail naming "<command> only runs against a local database"
    And it should fail naming "Cloud SQL instance cl-cms-test:us-central1:cl-cms-test-pg"
    And no connector should have been created

    Examples:
      | command     |
      | db:seed     |
      | db:reset    |
      | db:seed:ftm |

  Scenario Outline: Fixtures, reset and FTM content refuse a Cloud SQL IAM user before connecting (spec 013 T005)
    When I run "db:<command>" against the URL "<url>"
    Then it should fail naming "db:<command> refuses a Cloud SQL IAM user"
    And it should fail naming "only db:migrate runs on a deployed or shared database"

    Examples:
      | command  | url                                                                     |
      | seed     | postgresql://cl-cms-api-runtime%40cl-cms-test.iam@127.0.0.1:5434/cms     |
      | reset    | postgresql://cl-cms-api-runtime%40cl-cms-test.iam@127.0.0.1:5434/cms     |
      | seed:ftm | postgresql://cl-cms-api-runtime%40cl-cms-test.iam@127.0.0.1:5434/cms     |
      | seed     | postgresql://operator%40example.org@localhost:5432/cms                  |
      | seed     | postgresql://migrator.iam@localhost:5432/cms                            |

  Scenario: A command that is not local-only (like db:migrate) still runs as a Cloud SQL IAM user through a proxy
    Given a probe command that does not need files
    When I run the probe against the URL "postgresql://cl-cms-api-runtime%40cl-cms-test.iam@127.0.0.1:5434/cms"
    Then the probe should have run

  Scenario: A local-only command connected to a Cloud SQL instance is refused before it writes (spec 013 T005)
    Given a local probe command
    And the database turns out to be a Cloud SQL instance
    When I run the probe against the URL "postgresql://postgres:secret@127.0.0.1:5434/cms"
    Then it should fail naming "db:probe refuses a Cloud SQL instance"
    And the probe should not have run

  Scenario: A local-only command on a database that is not Cloud SQL runs
    Given a local probe command
    When I run the probe against the URL "postgresql://cms:cms@localhost:5432/cms"
    Then the probe should have run

  Scenario: A local-only command on a database marked as a deployment is refused before it runs (spec 015 T004)
    Given a local probe command
    And the database turns out to be marked as the deployment "test"
    When I run the probe against the URL "postgresql://cms:secret@127.0.0.1:5433/cms"
    Then it should fail naming "db:probe refuses a database marked as the deployment"
    And the probe should not have run

  Scenario: Migrate under CMS_DEPLOYMENT=test runs the migrations, then marks the database (spec 015 T012)
    Given a migrate command with stubbed migrations and marking
    When I run it with CMS_DEPLOYMENT "test"
    Then the stubs should have run "migrate, mark test"
    And the report should mention "marked as the deployment"

  Scenario: Migrate without CMS_DEPLOYMENT runs the migrations and marks nothing (spec 015 T012)
    Given a migrate command with stubbed migrations and marking
    When I run it without CMS_DEPLOYMENT
    Then the stubs should have run "migrate"

  Scenario Outline: Migrate waits for a lock at most <ms> ms when MIGRATE_LOCK_TIMEOUT_MS is "<set>" (Git Issue #200)
    Given a migrate command with stubbed migrations and marking
    When I run it with MIGRATE_LOCK_TIMEOUT_MS "<set>"
    Then the migrations should have been given a lock timeout of <ms> ms

    Examples:
      | set   | ms    |
      |       | 5000  |
      | 30000 | 30000 |

  Scenario: Migrate refuses a lock timeout that is not a positive number of ms before migrating anything (Git Issue #200)
    Given a migrate command with stubbed migrations and marking
    When I run it with MIGRATE_LOCK_TIMEOUT_MS "0"
    Then it should fail naming "MIGRATE_LOCK_TIMEOUT_MS"
    And the stubs should have run nothing

  Scenario: Migrate refuses a CMS_DEPLOYMENT with a leading space before migrating anything (spec 015 T012)
    Given a migrate command with stubbed migrations and marking
    When I run it with CMS_DEPLOYMENT " test"
    Then it should fail naming "CMS_DEPLOYMENT"
    And it should fail naming "surrounding whitespace"
    And the stubs should have run ""

  Scenario Outline: Migrate refuses an unsafe CMS_DEPLOYMENT before migrating anything (spec 016 T015)
    Given a migrate command with stubbed migrations and marking
    When I run it with CMS_DEPLOYMENT "<value>"
    Then it should fail naming "CMS_DEPLOYMENT"
    And it should fail naming "nothing was migrated"
    And the stubs should have run ""

    Examples:
      | value         |
      | none          |
      | Test          |
      | test_1        |
      | te st         |

  Scenario: Migrate refuses a CMS_DEPLOYMENT with a trailing space before migrating anything (spec 015 T012)
    Given a migrate command with stubbed migrations and marking
    When I run it with CMS_DEPLOYMENT "test "
    Then it should fail naming "CMS_DEPLOYMENT"
    And the stubs should have run ""

  Scenario: An unknown command is a usage error, exit code 2 (spec 016)
    When I run the unknown command "drop-everything" against the real command map
    Then it should fail with exit code 2 naming "usage: db <migrate|seed|reset|seed:ftm|status|rollback|register-library|backfill-packs|copy-export|copy-load|copy-verify>"

  Scenario Outline: Wrong rollback flags are a usage error, exit code 2, before anything runs (spec 016)
    Given a rollback command with a stubbed rollback on a database marked as ""
    When I run it with the arguments "<args>"
    Then it should fail with exit code 2 naming "<message>"
    And it should fail naming "usage: db rollback (--to <tag|none> | --steps <n>)"
    And the stubbed rollback should not have run

    Examples:
      | args                       | message                              |
      |                            | give exactly one of --to and --steps |
      | --to 0011_apps --steps 1   | give exactly one of --to and --steps |
      | --steps 0                  | --steps takes a positive whole number |
      | --steps two                | --steps takes a positive whole number |
      | --to 0011_apps --force     | Unknown option '--force'             |
      | --to 0011_apps extra       | Unexpected argument 'extra'          |
      | --to                       | argument missing                     |

  Scenario Outline: A rollback needs --deployment naming a marked database, and refuses it on an unmarked one, exit code 5 (spec 016)
    Given a rollback command with a stubbed rollback on a database marked as "<marker>"
    When I run it with the arguments "<args>"
    Then it should fail with exit code 5 naming "<message>"
    And the stubbed rollback should not have run

    Examples:
      | marker | args                             | message                                                     |
      | test   | --to 0011_apps                   | marked as the deployment "test": confirm with --deployment test |
      | test   | --to 0011_apps --deployment prod | --deployment prod does not match the database's marker "test" |
      |        | --to 0011_apps --deployment test | the database is not marked as a deployment                  |

  Scenario: A rollback of a marked database named by --deployment runs, its flags passed through (spec 016)
    Given a rollback command with a stubbed rollback on a database marked as "test"
    When I run it with the arguments "--to 0011_apps --deployment test --allow-data-loss --dry-run"
    Then the stubbed rollback should have been asked for "to 0011_apps, allow data loss, dry run"
    And the report should mention "dry run: would roll back 0013_x; head would be 0011_apps"

  Scenario: A rollback by steps of an unmarked database runs (spec 016)
    Given a rollback command with a stubbed rollback on a database marked as ""
    When I run it with the arguments "--steps 2"
    Then the stubbed rollback should have been asked for "steps 2"
    And the report should mention "rolled back 0013_x; head is now 0011_apps"

  Scenario Outline: Status prints the head, applied, pending and deployment lines (spec 016)
    Given a status command whose database is at "<head>" with <applied> of 14 applied, <unknown> unknown, pending "<pending>", marked as "<marker>"
    When I run the status command
    Then the report lines after the first should be "<lines>"

    Examples:
      | head                        | applied | unknown | pending              | marker | lines                                                                                                   |
      | 0012_apps_schema_fetched_at | 13      | 0       | 0013_session-profile | test   | head: 0012_apps_schema_fetched_at \| applied: 13 of 14 known to this image \| pending: 0013_session-profile \| deployment: test |
      | none                        | 0       | 0       | 0000_engines, 0001_languages |  | head: none \| applied: 0 of 14 known to this image \| pending: 0000_engines, 0001_languages \| deployment: none |
      | unknown                     | 15      | 1       |                      |        | head: unknown \| applied: 15 of 14 known to this image; 1 applied migration(s) are not in this image (a newer image applied them) \| pending: none \| deployment: none |

  Scenario Outline: How node dist/db.js reports a failure: one line and an exit code (spec 016)
    When "<command>" fails with <error>
    Then the failure line should be "<line>" with exit code <code>
    And the failure should be exactly one line

    Examples:
      | command  | error                    | line                                                                                     | code |
      | rollback | a data-loss refusal "x"  | db:rollback: refused: x                                                                   | 3    |
      | rollback | a usage error "bad"      | db:rollback: usage: bad                                                                   | 2    |
      | frob     | a usage error "usage: db <a\|b>" | db:frob: usage: db <a\|b>                                                     | 2    |
      | rollback | a failed rollback "y"    | db:rollback: failed: y                                                                    | 1    |
      | migrate  | a connection refused     | db:migrate: failed: cannot reach Postgres at localhost:5432 (ECONNREFUSED); is it running? Check DATABASE_URL | 1    |
      | migrate  | an error "boom"          | db:migrate: failed: boom                                                                  | 1    |
      | migrate  | the string "boom"        | db:migrate: failed: boom                                                                  | 1    |
      | copy-export | a file-system error   | db:copy-export: failed: EACCES: permission denied, mkdir '/srv/bundles/out'               | 1    |

  Scenario: A failure without valid database settings keeps its message (spec 016)
    When without database settings, "migrate" fails with a connection refused
    Then the failure line should be "db:migrate: failed: connect ECONNREFUSED 127.0.0.1:5432" with exit code 1

  Scenario Outline: Every refusal and failure is exactly one stderr line (spec 016 T006)
    When "rollback" fails with <error>
    Then the failure line should be "<line>" with exit code <code>
    And the failure should be exactly one line
    And stdout should get nothing

    Examples:
      | error                        | line                                                                    | code |
      | a usage error "bad"          | db:rollback: usage: bad                                                 | 2    |
      | a data-loss refusal "x"      | db:rollback: refused: x                                                 | 3    |
      | a deployment refusal         | db:rollback: refused: confirm with --deployment test                    | 5    |
      | an unknown-migration refusal | db:rollback: refused: migrated by a newer image                         | 6    |
      | a failed rollback "y"        | db:rollback: failed: y                                                  | 1    |
      | an error over two lines      | db:rollback: failed: relation "x" does not exist LINE 1: DROP TABLE x   | 1    |
      | a refusal over two lines     | db:rollback: refused: first second                                      | 3    |

  Scenario: An irreversible refusal is one stderr line; its manual steps go to stdout (spec 016 T006)
    When "rollback" fails with an irreversible refusal with manual steps
    Then the failure line should be "db:rollback: refused: 0014_x is irreversible (lost); by hand: 1. restore; 2. delete the row" with exit code 4
    And the failure should be exactly one line
    And stdout should get "manual steps for 0014_x:\n  1. restore\n  2. delete the row"
