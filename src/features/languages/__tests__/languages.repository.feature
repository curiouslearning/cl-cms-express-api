Feature: Languages repository contract
  Every LanguagesRepository implementation (the mock and Postgres) behaves the same, starting from the fixtures.

  Background:
    Given a languages repository seeded with the fixtures

  Scenario: Languages are listed by code and found by code
    Then the language codes should be "en, es, fr, haitian-creole, sw"
    And the language "fr" should have the description "Pilot for West Africa"
    And the language "xx" should not exist

  Scenario: A new language is inserted with its exact creation time
    When I insert the language "pt" named "Portuguese" created at "2026-10-13T01:02:03.456Z"
    Then the insert should return the language "pt"
    And the language codes should be "en, es, fr, haitian-creole, pt, sw"
    And the language "pt" should have been created at "2026-10-13T01:02:03.456Z"

  Scenario: A taken code is refused and the existing language is kept
    When I insert the language "en" named "Not English" created at "2026-10-13T00:00:00.000Z"
    Then the insert should be refused
    And the language "en" should be named "English"

  Scenario: Two simultaneous inserts of one code: exactly one wins
    When two requests insert the language "zu" at the same time
    Then exactly one insert should succeed

  Scenario: Updating a language
    When I rename the language "es" to "Castilian"
    Then the update should return the language "es" named "Castilian"
    And the language "es" should be named "Castilian"
    When I update the language "es" with nothing
    Then the update should return the language "es" named "Castilian"
    When I rename the language "xx" to "Nothing"
    Then the update should return nothing

  Scenario: Fixtures read as active, Latin and left to right
    Then the language "fr" should have status "active", script "Latin" and direction "ltr"

  Scenario: Script and direction are stored and patched
    When I insert the language "ar" named "Arabic" with script "Arabic" and direction "rtl"
    Then the language "ar" should have status "draft", script "Arabic" and direction "rtl"
    When I set the script of "ar" to "Latin" and its direction to "ltr"
    Then the language "ar" should have status "draft", script "Latin" and direction "ltr"

  Scenario: Changing the status is a compare-and-set
    When I set the status of "es" from "active" to "retired"
    Then the status change should return the language "es" with status "retired"
    When I set the status of "es" from "active" to "draft"
    Then the status change should report a stale status
    And the language "es" should have status "retired", script "Latin" and direction "ltr"
    When I set the status of "xx" from "active" to "retired"
    Then the status change should return nothing

  Scenario: Two racing status changes from the same status: exactly one wins
    When two requests set the status of "fr" from "active" to "draft" and to "retired"
    Then exactly one status change should succeed

  Scenario: Deleting a language
    When I delete the language "haitian-creole"
    Then the delete should report true
    And the language codes should be "en, es, fr, sw"
    When I delete the language "haitian-creole"
    Then the delete should report false
