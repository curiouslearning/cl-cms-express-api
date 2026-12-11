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
