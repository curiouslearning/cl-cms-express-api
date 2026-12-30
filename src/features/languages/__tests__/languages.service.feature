Feature: Languages service
  Game counting and language lifecycle rules, independent of HTTP

  Scenario: A game counts as production when any of its language packs is in production
    Given these language packs exist:
      | engineSlug | bookSlug | langCode | status      |
      | ftm        |          | en       | production  |
      | ftm        |          | en       | development |
      | crwp       | the-cat  | en       | development |
      | ftm        |          | fr       | development |
    When I count games per language
    Then "en" should have 1 production and 1 development game
    And "fr" should have 0 production and 1 development game

  Scenario: A language's number of games counts each game once, in whatever channel its packs are (Git Issue #45)
    Given these language packs exist:
      | engineSlug | bookSlug | langCode | status      |
      | ftm        |          | en       | production  |
      | ftm        |          | en       | development |
      | crwp       | the-cat  | en       | development |
      | ftm        |          | fr       | development |
    When I list the languages
    Then the numbers of games should be "en 2, es 0, fr 1"
    And each should be the sum of the two old counts

  Scenario: The native name defaults to the display name
    Given the clock reads "2026-10-01T09:00:00.000Z"
    When I create the language "de" named "German"
    Then the created language should have native name "German" and be created at "2026-10-01T09:00:00.000Z"

  Scenario: A created language gets its language manifest before the rebuild is asked (#121)
    When I create the language "de" named "German"
    Then the language manifest of "de" should have been asked for, then the rebuild "language created"

  Scenario: A new language is a draft with the moves the state machine allows
    When I create the language "de" named "German"
    Then the created language should be a "draft" with allowed transitions "active,retired"

  Scenario: The list can be limited to some statuses
    When I list the languages with the status "retired"
    Then the listed language codes should be ""

  Scenario: The list asks the library for every language's counts in one call
    Given the library holds 4 words and 2 sentences in "es"
    When I list the languages
    Then the library should have been asked once
    And "es" should show 4 words and 2 sentences and "fr" should show 0 words

  Scenario: One language asks for its own counts only
    Given the library holds 4 words and 2 sentences in "es"
    When I get the language "es"
    Then the library should have been asked once for "es"

  Scenario: A status change that lost a race is judged again against the new status
    Given another editor retires "es" just before my change is written
    When I change the status of "es" to "draft"
    Then a "InvalidTransitionError" should be raised

  Scenario: A status change that lost a race but is still allowed goes through
    Given another editor moves "es" to draft just before my change is written
    When I change the status of "es" to "retired"
    Then the language "es" should now be "retired"

  Scenario: A language cannot be moved when it is unknown
    When I change the status of "zz" to "draft"
    Then a "NotFoundError" should be raised

  Scenario: Seeding hands the language to the workflow and returns what it created
    Given the seeding workflow creates 3 words and 2 sentences
    When I seed the language "es" from the template
    Then the workflow should have been asked for "es"
    And the seeding result should be 3 words and 2 sentences

  Scenario: Seeding reads only the language itself, not its counts
    Given the seeding workflow creates 3 words and 2 sentences
    When I seed the language "es" from the template
    Then the library should not have been asked

  Scenario: Seeding an unknown language is not found and the workflow is not asked
    Given the seeding workflow creates 3 words and 2 sentences
    When I seed the language "zz" from the template
    Then a "NotFoundError" should be raised
    And the workflow should not have been asked

  Scenario: One row with a stored status the machine does not know does not break the list
    Given the language "zz" is stored with the status "bogus"
    When I list the languages
    Then the language "zz" should list no allowed transitions
    And the library should have been asked once

  Scenario: Moving a language whose stored status is not valid is a server error, not a conflict
    Given the language "zz" is stored with the status "bogus"
    When I change the status of "zz" to "active"
    Then a "CorruptStateError" should be raised

  Scenario: A language with any content cannot be deleted
    Given these language packs exist:
      | engineSlug | bookSlug | langCode | status      |
      | ftm        |          | sw       | development |
    When I try to delete the language "sw"
    Then a "ConflictError" should be raised

  Scenario: Every refusal to delete ends by telling the editor to retire the language
    Given the language "sw" has 3 graphemes, phonemes or words
    When I try to delete the language "sw"
    Then the error message should end with "; retire it instead"

  Scenario: A language with phonics content cannot be deleted
    Given the language "sw" has 3 graphemes, phonemes or words
    When I try to delete the language "sw"
    Then a "ConflictError" should be raised

  Scenario: A language that app contents use cannot be deleted (spec 010)
    Given the language "sw" has 2 app contents
    When I try to delete the language "sw"
    Then a "ConflictError" should be raised
    And the error message should mention "app contents"

  Scenario: A language that has recordings cannot be deleted; one without can (Git Issue #39, R-60)
    Given the language "sw" has 1 kept recordings
    When I try to delete the language "sw"
    Then the refusal should be the conflict "This language has recordings that are kept; it cannot be deleted; retire it instead"
    When I try to delete the language "fr"
    Then nothing should be refused

  Scenario: A language whose only trace is a library snapshot cannot be deleted, and the refusal says so (Git Issue #58)
    Given the language "sw" has 1 library snapshots
    When I try to delete the language "sw"
    Then the refusal should be the conflict "Language "sw" has library snapshots, which are never deleted (a Publish takes one), so it can only be retired, not deleted; retire it instead"
    When I try to delete the language "fr"
    Then nothing should be refused

  Scenario: Something that refers to the language meanwhile wins, and the refusal names every kind (Git Issue #58)
    Given something refers to the language "sw" just before it is deleted
    When I try to delete the language "sw"
    Then the refusal should be the conflict "Language "sw" has graphemes, phonemes, words, library assets, library snapshots, recordings or app contents and cannot be deleted; retire it instead"

  Scenario Outline: A change that leaves nothing to change answers the language as it is and asks for no rebuild (Git Issue #71)
    When I change the language "fr" with <body>
    Then the language should be answered as it is
    And no rebuild should have been asked

    Examples:
      | body                                              |
      | {}                                                |
      | {"displayName": "", "displayNameNative": "   "}   |

  Scenario: A change with nothing to change to an unknown language is not found (Git Issue #71)
    When I change the language "zz" with {}
    Then a "NotFoundError" should be raised
    And no rebuild should have been asked

  Scenario: A change asks for one rebuild (Git Issue #71)
    When I change the language "fr" with {"description": "Changed"}
    Then the language "fr" should have the description "Changed"
    And one rebuild should have been asked
