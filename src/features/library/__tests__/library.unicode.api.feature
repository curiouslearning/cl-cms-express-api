Feature: Unicode normalisation of user text (spec 019 T017)
  Text is stored in Unicode NFC, so "é" typed as U+00E9 and as "e" + U+0301 is the same text: a decomposed input is
  stored composed, and a composed and a decomposed duplicate are rejected. The same holds for labels, IPA, glosses, tags
  and the library's search term. In these scenarios "é" is the composed form and "é" the decomposed one.

  Background:
    Given I am signed in as an editor

  Scenario: A decomposed word, gloss and tags are stored NFC; a duplicate in the other form is rejected
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "café", "gloss": "un café", "tags": ["é", "noun"], "segments": [] }
      """
    Then the response status should be 201
    And the response field "text" should equal "café"
    And the response field "gloss" should equal "un café"
    And the response field "tags" should equal ["é", "noun"]
    And I remember the response field "id" as "cafe"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "café", "segments": [] }
      """
    Then the response status should be 409
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "other", "tags": ["é", "é"], "segments": [] }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "thé", "segments": [] }
      """
    And I PATCH "/api/words/{{cafe}}" with:
      """
      { "text": "thé" }
      """
    Then the response status should be 409

  Scenario: A decomposed grapheme is stored NFC and its composed duplicate is a 409
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "en", "text": "é" }
      """
    Then the response status should be 201
    And the response field "text" should equal "é"
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "en", "text": "é" }
      """
    Then the response status should be 409

  Scenario: A grapheme's notes are stored NFC, on create and on update
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "en", "text": "xyz", "notes": "café" }
      """
    Then the response status should be 201
    And the response field "notes" should equal "café"
    And I remember the response field "id" as "q"
    When I PATCH "/api/graphemes/{{q}}" with:
      """
      { "notes": "thé" }
      """
    Then the response status should be 200
    And the response field "notes" should equal "thé"

  Scenario: A phoneme's label and IPA are stored NFC and its duplicate is a 409
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "/é/", "ipa": "é" }
      """
    Then the response status should be 201
    And the response field "label" should equal "/é/"
    And the response field "ipa" should equal "é"
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "/é/" }
      """
    Then the response status should be 409

  Scenario: Syllables and sentences are stored NFC and their duplicates are 409
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "be\u0301" }
      """
    Then the response status should be 201
    And the response field "text" should equal "b\u00e9"
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "b\u00e9" }
      """
    Then the response status should be 409
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "Un cafe\u0301", "gloss": "cafe\u0301" }
      """
    Then the response status should be 201
    And the response field "text" should equal "Un caf\u00e9"
    And the response field "gloss" should equal "caf\u00e9"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "Un caf\u00e9" }
      """
    Then the response status should be 409

  Scenario: A decomposed search term and tag match composed text and tags
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "caf\u00e9", "tags": ["\u00e9t\u00e9"], "segments": [] }
      """
    And I GET "/api/library/assets?language=en&type=word&q=cafe%CC%81"
    Then the response field "total" should equal 1
    And the response field "items.0.text" should equal "caf\u00e9"
    When I GET "/api/library/assets?language=en&type=word&q=CAFE%CC%81"
    Then the response field "total" should equal 1
    When I GET "/api/library/assets?language=en&type=word&tag=e%CC%81te%CC%81"
    Then the response field "total" should equal 1
