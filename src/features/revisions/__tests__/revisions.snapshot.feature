Feature: The publish snapshot (spec 032, CLT-209)
  The loader reads every language and builds every app list in one go, for the generator.

  Scenario: Every language comes with its app list, the revision and the publish time
    Given the languages "es" (active) and "fr" (draft), where "es" has the app "ftm"
    When the snapshot for revision 7 at "2026-11-20T09:30:00.000Z" is loaded
    Then the snapshot should have revision 7 and the publish time "2026-11-20T09:30:00.000Z"
    And the snapshot languages should be "es, fr" with their language fields
    And the app list of "es" should be "ftm" and the app list of "fr" should be empty
    And the app lists should have been built once, for "es, fr"

  Scenario: A language that will be published gets its asset set; one that will not, none (CLT-130)
    Given the languages "es" (active) and "fr" (draft), where "es" has the app "ftm"
    And the asset set of each language is its code's letter
    When the snapshot for revision 7 at "2026-11-20T09:30:00.000Z" is loaded
    Then the asset set of "es" should be "es.grapheme.a"
    And "fr" should have no asset set
    And asset sets should have been worked out for "es" only

  Scenario: An asset set that can't be worked out is left out, and the publish goes on (CLT-130 review #1)
    Given the languages "es" (active) and "fr" (draft), where "es" has the app "ftm"
    And working out the asset set of "es" breaks with "connection lost"
    When the snapshot for revision 7 at "2026-11-20T09:30:00.000Z" is loaded
    Then "es" should have no asset set
    And a warning should name "es" and "connection lost"

  Scenario: An app whose asset check couldn't run is logged when publishing (CLT-130 review #7)
    Given the languages "es" (active) and "fr" (draft), where "es" has the app "ftm"
    And the asset check of "ftm::es" couldn't run because "Unknown engine"
    When the snapshot for revision 7 at "2026-11-20T09:30:00.000Z" is loaded
    Then the asset set of "es" should be "es.grapheme.a"
    And a warning should name "ftm::es" and "Unknown engine"
