Feature: What a reviewer sees (Git Issue #61, F18)
  A reviewer sees only the languages an admin gave them, and never which games use an asset or who edited it.

  Background:
    Given the CMS has the languages "en, es, fr"
    And the reviewer covers "fr"

  Scenario: The languages listed are the reviewer's own
    Then their languages should be "fr"

  Scenario: A reviewer who covers no language sees none
    Given the reviewer covers ""
    Then their languages should be ""

  Scenario Outline: Another language is refused alike, whether the CMS has it or not
    When they ask for the <what> of "<language>"
    Then it should be refused with "You do not review this language"

    Examples:
      | what   | language |
      | words  | es       |
      | words  | xx       |
      | games  | es       |
      | games  | xx       |

  Scenario: A language taken away is refused at the next request
    When they ask for the words of "fr"
    Then it should be answered
    Given the reviewer covers "es"
    When they ask for the words of "fr"
    Then it should be refused with "You do not review this language"

  Scenario: An asset carries its text, picture and recordings, and nothing about staff or games
    When they ask for the words of "fr"
    Then the assets should be:
      """
      [{ "type": "word", "id": "w1", "text": "chat", "imageUrl": null, "recordings": [{ "label": null, "audioUrl": "https://cms/w1" }] }]
      """

  Scenario: A letter has a recording for each of its sounds
    When they ask for the graphemes of "fr"
    Then the assets should be:
      """
      [{ "type": "grapheme", "id": "g1", "text": "c", "imageUrl": "https://cms/g1",
         "recordings": [{ "label": "k", "audioUrl": "https://cms/s1" }, { "label": "s", "audioUrl": null }] }]
      """

  Scenario: The games are those of the live file, with the versions of their packs
    A game with a part the CMS no longer has is left out, not shown with a part missing.
    Given the live revision holds this file of the language:
      """
      { "schemaVersion": 2, "revision": 4, "langCode": "fr", "apps": [
        { "id": "ftm::fr", "engine": "ftm", "book": null, "title": "Feed The Monster", "url": "https://x", "packs": [
          { "kind": "engine", "id": "e3", "size": 1 }, { "kind": "lang", "id": "l7", "size": 1 }] },
        { "id": "crwp:the-dog::fr", "engine": "crwp", "book": "the-dog", "title": "The Dog", "url": "https://x", "packs": [
          { "kind": "engine", "id": "e3", "size": 1 }, { "kind": "lang", "id": "gone", "size": 1 }] },
        { "id": "crwp:the-cat::fr", "engine": "crwp", "book": "the-cat", "title": "The Cat", "url": "https://x", "packs": [
          { "kind": "engine", "id": "e3", "size": 1 }] }] }
      """
    When they ask for the games of "fr"
    Then the games should be:
      """
      [{ "appKey": "ftm", "title": "Feed The Monster", "packs": [{ "kind": "engine", "version": 3 }, { "kind": "lang", "version": 7 }] },
       { "appKey": "crwp:the-cat", "title": "The Cat", "packs": [{ "kind": "engine", "version": 3 }] }]
      """
    Given the language is "retired"
    When they ask for the games of "fr"
    Then the games should be:
      """
      []
      """

  Scenario: A language with nothing live has no games to review
    Given the live revision holds no file of the language
    When they ask for the games of "fr"
    Then the games should be:
      """
      []
      """

  Scenario: A live file that cannot be read is an error of the server, not an empty list
    Given the live revision holds this file of the language:
      """
      { "apps": [{ "engine": "ftm" }] }
      """
    When they ask for the games of "fr"
    Then it should fail as a server error mentioning "The live file of the language"
