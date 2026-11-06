Feature: Syllables (spec 019, contract §4)
  A syllable is a unit of a language with text and (from the next task) audio. Text is unique per language; the
  library list shows a new syllable at once; the stable key comes from the registry. Seed: languages include English
  ("en") and Haitian Creole ("haitian-creole", no content).

  Scenario: An editor creates, reads, lists, renames and deletes a syllable
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "  ba " }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/syllables/[0-9a-f-]{36}$"
    And the response field "text" should equal "ba"
    And the response field "key" should equal "en.syllable.ba"
    And the response field "languageCode" should equal "en"
    And the response field "hasAudio" should equal false
    And I remember the response field "id" as "ba"
    When I GET "/api/syllables/{{ba}}"
    Then the response status should be 200
    And the response field "text" should equal "ba"
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "Ab" }
      """
    And I GET "/api/syllables?language=en"
    Then the response should be a list of 2 items
    And the response field "0.text" should equal "Ab"
    And the response field "1.text" should equal "ba"
    When I PATCH "/api/syllables/{{ba}}" with:
      """
      { "text": "bu" }
      """
    Then the response status should be 200
    And the response field "text" should equal "bu"
    And the response field "key" should equal "en.syllable.ba"
    When I DELETE "/api/syllables/{{ba}}"
    Then the response status should be 204
    When I GET "/api/syllables/{{ba}}"
    Then the response status should be 404

  Scenario: The library shows a new syllable at once, by text and by count
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I GET "/api/library/summary?language=en"
    Then the response field "counts.syllable.total" should equal 1
    And the response field "counts.syllable.missingAudio" should equal 1
    When I GET "/api/library/assets?language=en&type=syllable&q=b"
    Then the response field "total" should equal 1
    And the response field "items.0.type" should equal "syllable"
    And the response field "items.0.key" should equal "en.syllable.ba"
    And the response field "items.0.audioState" should equal "missing"
    And the response field "items.0.audioUrl" should equal null

  Scenario: The library detail of a syllable has no composition
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I remember the response field "id" as "ba"
    And I GET "/api/library/assets/{{ba}}"
    Then the response status should be 200
    And the response field "detail.type" should equal "syllable"
    And the response field "usedBy" should equal []

  Scenario: A text is unique per language, case-sensitively
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"
    When I POST "/api/syllables" with:
      """
      { "languageCode": "haitian-creole", "text": "ba" }
      """
    Then the response status should be 201
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "BA" }
      """
    Then the response status should be 201
    And the response field "key" should equal "en.syllable.ba-2"

  Scenario: Renaming to a taken text is a 409
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "bu" }
      """
    And I remember the response field "id" as "bu"
    And I PATCH "/api/syllables/{{bu}}" with:
      """
      { "text": "ba" }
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
      | POST   | /api/syllables                                | { "languageCode": "zz", "text": "ba" }        |
      | POST   | /api/syllables                                | { "languageCode": "en", "text": "   " }       |
      | POST   | /api/syllables                                | { "languageCode": "en" }                      |
      | POST   | /api/syllables                                | { "languageCode": "en", "text": "ba", "x": 1 } |
      | PATCH  | /api/syllables/10000000-0000-4000-8000-000000000001 | { "languageCode": "fr" }                |

  Scenario: Malformed ids and a missing language are 400; an unknown syllable is 404
    Given I am signed in as an editor
    When I GET "/api/syllables/not-a-uuid"
    Then the response status should be 400
    When I GET "/api/syllables"
    Then the response status should be 400
    When I GET "/api/syllables/10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I DELETE "/api/syllables/10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I PATCH "/api/syllables/10000000-0000-4000-8000-0000000000ff" with:
      """
      { "text": "x" }
      """
    Then the response status should be 404

  Scenario: Contributors read but cannot write
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I remember the response field "id" as "ba"
    Given I am signed in as a contributor
    When I GET "/api/syllables?language=en"
    Then the response status should be 200
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "bu" }
      """
    Then the response status should be 403
    When I PATCH "/api/syllables/{{ba}}" with:
      """
      { "text": "x" }
      """
    Then the response status should be 403
    When I DELETE "/api/syllables/{{ba}}"
    Then the response status should be 403

  Scenario: A language with syllables cannot be deleted; afterwards its registry rows go and its keys are free again
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "haitian-creole", "text": "ba" }
      """
    And I remember the response field "id" as "ba"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error message should mention "library assets"
    When I DELETE "/api/syllables/{{ba}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204
    When I GET "/api/library/assets/{{ba}}"
    Then the response status should be 404
