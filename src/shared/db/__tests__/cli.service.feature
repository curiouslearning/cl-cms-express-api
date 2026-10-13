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
