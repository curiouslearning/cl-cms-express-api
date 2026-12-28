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

  Scenario Outline: The games are the published ones, with the versions of their packs
    A game that is switched off, or pins a part that no longer exists, is not published.
    Given the language is "active" and its manifest is "<state>"
    When they ask for the games of "fr"
    Then the games should be:
      """
      [{ "appKey": "ftm", "title": "Feed The Monster", "packs": [{ "kind": "engine", "version": 3 }] }]
      """

    Examples:
      | state      |
      | qa         |
      | production |

  Scenario Outline: A language that is not published has no games to review
    Given the language is "<status>" and its manifest is "<state>"
    When they ask for the games of "fr"
    Then the games should be:
      """
      []
      """

    Examples:
      | status | state       |
      | active | development |
      | active | missing     |
      | draft  | production  |
