Feature: Sentences (spec 019, contract §5)
  A sentence is a unit of a language with text, an optional gloss and (from the next task) audio. Text is unique per language; the
  library list shows a new sentence at once; the stable key comes from the registry. Seed: languages include English
  ("en") and Haitian Creole ("haitian-creole", no content).

  Scenario: An editor creates, reads, lists, renames and deletes a sentence
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "  I eat " }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/sentences/[0-9a-f-]{36}$"
    And the response field "text" should equal "I eat"
    And the response field "key" should equal "en.sentence.i-eat"
    And the response field "languageCode" should equal "en"
    And the response field "hasAudio" should equal false
    And I remember the response field "id" as "ba"
    When I GET "/api/sentences/{{ba}}"
    Then the response status should be 200
    And the response field "text" should equal "I eat"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "Ab c" }
      """
    And I GET "/api/sentences?language=en"
    Then the response should be a list of 2 items
    And the response field "0.text" should equal "Ab c"
    And the response field "1.text" should equal "I eat"
    When I PATCH "/api/sentences/{{ba}}" with:
      """
      { "text": "I run" }
      """
    Then the response status should be 200
    And the response field "text" should equal "I run"
    And the response field "key" should equal "en.sentence.i-eat"
    When I DELETE "/api/sentences/{{ba}}"
    Then the response status should be 204
    When I GET "/api/sentences/{{ba}}"
    Then the response status should be 404

  Scenario: The library shows a new sentence at once, by text and by count
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I eat" }
      """
    And I GET "/api/library/summary?language=en"
    Then the response field "counts.sentence.total" should equal 1
    And the response field "counts.sentence.missingAudio" should equal 1
    When I GET "/api/library/assets?language=en&type=sentence&q=eat"
    Then the response field "total" should equal 1
    And the response field "items.0.type" should equal "sentence"
    And the response field "items.0.key" should equal "en.sentence.i-eat"
    And the response field "items.0.audioState" should equal "missing"
    And the response field "items.0.audioUrl" should equal null

  Scenario: The library detail of a sentence has no composition
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I eat" }
      """
    And I remember the response field "id" as "ba"
    And I GET "/api/library/assets/{{ba}}"
    Then the response status should be 200
    And the response field "detail.type" should equal "sentence"
    And the response field "usedBy" should equal []

  Scenario: A text is unique per language, case-sensitively
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I eat" }
      """
    And I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I eat" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "haitian-creole", "text": "I eat" }
      """
    Then the response status should be 201
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I EAT" }
      """
    Then the response status should be 201
    And the response field "key" should equal "en.sentence.i-eat-2"

  Scenario: Renaming to a taken text is a 409
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I eat" }
      """
    And I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I run" }
      """
    And I remember the response field "id" as "bu"
    And I PATCH "/api/sentences/{{bu}}" with:
      """
      { "text": "I eat" }
      """
    Then the response status should be 409

  Scenario Outline: Bad input is a 400
    Given I am signed in as an editor
    When I <method> "<url>" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | method | url                                           | body                                          |
      | POST   | /api/sentences                                | { "languageCode": "zz", "text": "I eat" }        |
      | POST   | /api/sentences                                | { "languageCode": "en", "text": "   " }       |
      | POST   | /api/sentences                                | { "languageCode": "en" }                      |
      | POST   | /api/sentences                                | { "languageCode": "en", "text": "I eat", "x": 1 } |
      | PATCH  | /api/sentences/10000000-0000-4000-8000-000000000001 | { "languageCode": "fr" }                |

  Scenario: Malformed ids and a missing language are 400; an unknown sentence is 404
    Given I am signed in as an editor
    When I GET "/api/sentences/not-a-uuid"
    Then the response status should be 400
    When I GET "/api/sentences"
    Then the response status should be 400
    When I GET "/api/sentences/10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I DELETE "/api/sentences/10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I PATCH "/api/sentences/10000000-0000-4000-8000-0000000000ff" with:
      """
      { "text": "x y" }
      """
    Then the response status should be 404

  Scenario: Contributors read but cannot write
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I eat" }
      """
    And I remember the response field "id" as "ba"
    Given I am signed in as a contributor
    When I GET "/api/sentences?language=en"
    Then the response status should be 200
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I run" }
      """
    Then the response status should be 403
    When I PATCH "/api/sentences/{{ba}}" with:
      """
      { "text": "x y" }
      """
    Then the response status should be 403
    When I DELETE "/api/sentences/{{ba}}"
    Then the response status should be 403

  Scenario: A language with sentences cannot be deleted; afterwards its registry rows go and its keys are free again
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "haitian-creole", "text": "I eat" }
      """
    And I remember the response field "id" as "ba"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error message should mention "library assets"
    When I DELETE "/api/sentences/{{ba}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204
    When I GET "/api/library/assets/{{ba}}"
    Then the response status should be 404

  Scenario: The gloss round-trips; an empty gloss clears it; it is limited to 500 characters
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I eat", "gloss": "  I am eating " }
      """
    Then the response status should be 201
    And the response field "gloss" should equal "I am eating"
    And I remember the response field "id" as "eat"
    When I GET "/api/library/assets/{{eat}}"
    Then the response field "gloss" should equal "I am eating"
    When I PATCH "/api/sentences/{{eat}}" with:
      """
      { "gloss": "" }
      """
    Then the response field "gloss" should equal null
    When I PATCH "/api/sentences/{{eat}}" with:
      """
      { "gloss": "again" }
      """
    And I PATCH "/api/sentences/{{eat}}" with:
      """
      { "gloss": null }
      """
    Then the response field "gloss" should equal null
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "No gloss" }
      """
    Then the response field "gloss" should equal null
    When I PATCH "/api/sentences/{{eat}}" with:
      """
      { "gloss": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" }
      """
    Then the response status should be 400

  Scenario: A sentence of 500 characters is fine; 501 is not; the key slug is cut at 60 code points
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }
      """
    Then the response status should be 201
    And the response field "key" should match "^en\.sentence\.a{60}$"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }
      """
    Then the response status should be 400

  Scenario: A sentence and a syllable with the same text coexist, each with its own key
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    Then the response status should be 201
    And the response field "key" should equal "en.sentence.ba"
    When I GET "/api/library/summary?language=en"
    Then the response field "counts.syllable.total" should equal 1
    And the response field "counts.sentence.total" should equal 1
