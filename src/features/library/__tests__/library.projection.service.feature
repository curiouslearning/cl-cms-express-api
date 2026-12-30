Feature: Syllable and sentence references: projections and locks (Git Issue #114, contract §3)
  The library projects the syllables and sentences a gameplay document references, in the document's language, for the
  apps feature's reference port: `{ type, id, text, audioUrl }`, the audio URL absolute with the base (origin-relative
  with an empty base, the fingerprint form) or null without a recording. A missing row is `not-found`, a row of
  another language `wrong-language`. The mock locker says which referenced rows still exist.

  Background:
    Given the syllable "ka" in "en" with a recording
    And the syllable "ba" in "en" without a recording
    And the sentence "The cat sat." in "en" with a recording
    And the sentence "Le chat." in "fr" without a recording

  Scenario: Syllables and sentences project to their text and public audio URL
    When I project "syllable ka, syllable ba, sentence The cat sat." in "en" with the base "https://cms.example.org"
    Then "syllable ka" should project to { "type": "syllable", "id": "{{ka}}", "text": "ka", "audioUrl": "https://cms.example.org/api/public/syllables/{{ka}}/audio" }
    And "syllable ba" should project to { "type": "syllable", "id": "{{ba}}", "text": "ba", "audioUrl": null }
    And "sentence The cat sat." should project to { "type": "sentence", "id": "{{The cat sat.}}", "text": "The cat sat.", "audioUrl": "https://cms.example.org/api/public/sentences/{{The cat sat.}}/audio" }

  Scenario: With an empty base the audio URL is origin-relative
    When I project "syllable ka" in "en" with the base ""
    Then "syllable ka" should project to { "type": "syllable", "id": "{{ka}}", "text": "ka", "audioUrl": "/api/public/syllables/{{ka}}/audio" }

  Scenario: A missing row is not found; a row of another language is the wrong language
    When I project "sentence Le chat., syllable missing, sentence missing" in "en" with the base ""
    Then "sentence Le chat." should be "wrong-language"
    And "syllable missing" should be "not-found"
    And "sentence missing" should be "not-found"

  Scenario: Missing rows are looked up together, once per kind (Git Issue #57)
    When I project "sentence Le chat., syllable missing, sentence missing" in "en" with the base ""
    Then the ids looked up should be "syllable 1, sentence 2"

  Scenario: A syllable id given as a sentence is not found
    When I project "sentence ka" in "en" with the base ""
    Then "sentence ka" should be "not-found"

  Scenario: No reference reads nothing
    When I project "" in "en" with the base ""
    Then the projection should be empty

  Scenario: The mock locker returns the rows that exist and ignores other kinds
    When I lock "syllable ka, sentence Le chat., syllable missing, word ka"
    Then the locked keys should be "syllable ka, sentence Le chat."
