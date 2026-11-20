Feature: The publish snapshot (spec 032, CLT-209)
  The loader reads every language and builds every app list in one go, for the generator.

  Scenario: Every language comes with its app list, the revision and the publish time
    Given the languages "es" (active) and "fr" (draft), where "es" has the app "ftm"
    When the snapshot for revision 7 at "2026-11-20T09:30:00.000Z" is loaded
    Then the snapshot should have revision 7 and the publish time "2026-11-20T09:30:00.000Z"
    And the snapshot languages should be "es, fr" with their language fields
    And the app list of "es" should be "ftm" and the app list of "fr" should be empty
    And the app lists should have been built once, for "es, fr"
