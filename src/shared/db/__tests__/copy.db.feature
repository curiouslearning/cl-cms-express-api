Feature: The content copy's tables on Postgres (spec 084, Git Issue #84; npm run test:db only)

  Background:
    Given a migrated scratch database with the content item fixtures and a gameplay document version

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
