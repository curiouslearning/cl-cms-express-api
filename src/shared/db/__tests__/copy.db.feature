Feature: The content copy's tables on Postgres (spec 084, Git Issues #84 and #105; npm run test:db only)

  Background:
    Given a migrated scratch database with a row in every moved table

  Scenario: Every moved table holds rows, so the scenarios below cover all of them (Git Issue #105, finding (e))
    When I read every moved table through the copy port
    Then every moved table should have read at least one row

  Scenario: Rows read from the tables write back exactly into emptied tables
    When I read every moved table through the copy port
    And I empty the moved tables
    And I write the rows back in one copy transaction
    Then every moved table should read back exactly as before

  Scenario: Counters continue after the copied rows
    When I read every moved table through the copy port
    And I empty the moved tables
    And I write the rows back in one copy transaction
    Then a new content item should get a seq above every copied one
    And a new gameplay document version should get a seq above every copied one

  Scenario: A failed write leaves no row
    When I read every moved table through the copy port
    And I empty the moved tables
    And a copy transaction writes the rows and then fails
    Then every moved table should be empty

  Scenario: A second copy transaction is refused while one holds the lock
    Given another session holds the copy-load lock
    When I start a copy transaction
    Then it should report the lock as held

  Scenario: A snapshot does not see a row written after it began (Git Issue #105, finding (g))
    When a copy snapshot reads "languages", another session adds a language, and the snapshot reads "languages" again
    Then both reads in the snapshot should hold the same rows
    And a read after the snapshot should hold one row more

  Scenario: Timestamps read as UTC whatever the session's time zone (Git Issue #105, finding (d))
    Given the database's default time zone is "America/New_York"
    When I read every moved table through the copy port
    Then every "created_at" value read from "content_items" should end in "+00:00"

  Scenario: Export, load and verify end to end between two databases through the commands (Git Issue #105, finding (e))
    Given the source database is marked "test"
    And a second migrated scratch database marked "prod" is the target
    When I run "copy-export" on the source with "--out {bundle} --api-base https://test.example.org"
    Then the command should report "export: "
    And the command should report "warning: typed link under the source's API base, copied unchanged: acv-1 /linkUrl: https://test.example.org/keep"
    When I run "copy-load" on the target with "--bundle {bundle} --deployment prod --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org"
    Then the command should report "dry run: nothing was written"
    When I run "copy-load" on the target with "--bundle {bundle} --deployment prod --apply --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org"
    Then the command should report "api base: https://test.example.org -> https://prod.example.org, 2 resolved document(s) rebased"
    When I run "copy-verify" on the target with "--bundle {bundle} --api-base https://prod.example.org"
    Then the command should report "verify: ok"
    And every moved table on the target should read as on the source, the API base moved to "https://prod.example.org"
    And the target's "acv-1" resolved document should hold "https://prod.example.org/api/words/w1/audio" at "/word/audioUrl"
    And the target's "acv-0" resolved document should hold "https://prod.example.org/api/words/w1/audio" at "/word/audioUrl"
    And the target's "acv-1" resolved document should hold "https://test.example.org/keep" at "/linkUrl"
    And the target's active requirement version of the engine "ftm" should be revision 2, as on the source
    And a new requirement activation on the target should get a seq above every copied one
    When I run "copy-verify" on the target with "--bundle {bundle} --api-base https://prod.example.org" and PUBLIC_API_BASE "https://other.example.org"
    Then the command should fail with exit code 5 naming "--api-base https://prod.example.org is not the target's PUBLIC_API_BASE https://other.example.org"
    When I run "copy-load" on the target with "--bundle {bundle} --deployment prod --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org"
    Then the command should fail with exit code 8 naming "requirement_activations"
