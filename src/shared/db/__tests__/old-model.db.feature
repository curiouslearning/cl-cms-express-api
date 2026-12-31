Feature: The old publishing model's tables are left alone (Git Issue #45)
  `manifests` and `publishing_state` stay in the database until they are exported and dropped. Nothing reads or writes
  them any more.

  Scenario: Language, engine and content item changes and a restart leave both tables as they were
    Given the app runs on the seeded database, and both old tables hold a row of an earlier release
    When a language, an engine and a content item change, by an admin and by a token, and the server starts again
    Then every change should have succeeded
    And both old tables should hold exactly the rows they held
