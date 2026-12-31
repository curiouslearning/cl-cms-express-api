Feature: A gameplay document with the library as it is now (Git Issue #57)
  A preview of a game reads its live document with the references resolved again at that moment. Nothing is stored, so
  what the public address serves (the snapshot of the last save) does not change.

  Background:
    Given an app linked to the engine "ftm" whose documents point at a letter
    And the library's letter reads "a"
    And the English documents "Second" and "First" and the French document "Autre"

  Scenario: A library change shows in the current document and not in the public one
    Given the library's letter now reads "à"
    When I read the current document of "First"
    Then it should hold the letter "à" at "/api/public/graphemes/a/audio", for schema version "1.0.0"
    And the public document of "First" should still hold the letter "a"
    And "First" should still have 1 version

  Scenario: A reference that no longer resolves is refused with its place
    Given the library's letter is gone
    When I read the current document of "First"
    Then it should be refused with 422 "CONTENT_INVALID" naming "/letter"

  Scenario: A document without a version for the active schema version cannot be read
    Given the English document "Ahead" is saved only for the schema version "1.1.0", which is not active
    When I read the current document of "Ahead"
    Then it should be refused with 409 "CONTENT_VERSION_MISSING"
    And the playable documents of "ftm" in "en" should be "First, Second"

  Scenario: The playable documents of a game are its app's live documents in the language, by name
    Then the playable documents of "ftm" in "en" should be "First, Second"
    And the playable documents of "ftm" in "fr" should be "Autre"
    And the playable documents of "crwp" in "en" should be ""

  Scenario: An unknown document is not found
    When I read the current document of an unknown id
    Then it should be refused with 404 "NOT_FOUND"
