Feature: Library asset detail (spec 019, contract §2 GET /api/library/assets/{id})
  The detail adds the type-specific part (`detail`) and `usedBy` to the summary. The id is the asset's own id, so the
  same id works with /api/words/{id} and the other phonics routes. Seed: English graphemes a-z (10000000-…NN) with
  phonemes (20000000-…NN) and one sound each (30000000-…NN).

  Background:
    Given I am signed in as an editor

  Scenario: A grapheme with its notes, image flag and sounds
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003" with:
      """
      { "notes": "hard c" }
      """
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000003"
    Then the response status should be 200
    And the response field "id" should equal "10000000-0000-4000-8000-000000000003"
    And the response field "key" should equal "en.grapheme.c"
    And the response field "type" should equal "grapheme"
    And the response field "audioState" should equal "linked"
    And the response field "detail.type" should equal "grapheme"
    And the response field "detail.notes" should equal "hard c"
    And the response field "detail.hasImage" should equal false
    And the response field "detail.sounds" should be a list of 1 item
    And the response field "detail.sounds.0.id" should equal "30000000-0000-4000-8000-000000000003"
    And the response field "detail.sounds.0.graphemeId" should equal "10000000-0000-4000-8000-000000000003"
    And the response field "detail.sounds.0.graphemeText" should equal "c"
    And the response field "detail.sounds.0.phoneme.label" should equal "c"
    And the response field "detail.sounds.0.phoneme.ipa" should equal null
    And the response field "detail.sounds.0.hasAudio" should equal true
    And the response field "detail.sounds.0.audioUrl" should equal "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    And the response field "detail.sounds.0.sortOrder" should equal 0
    And the response field "usedBy" should equal []

  Scenario: A phoneme lists the sounds that use it
    When I GET "/api/library/assets/20000000-0000-4000-8000-000000000003"
    Then the response status should be 200
    And the response field "detail.type" should equal "phoneme"
    And the response field "detail.ipa" should equal null
    And the response field "detail.sounds" should be a list of 1 item
    And the response field "detail.sounds.0.graphemeText" should equal "c"
    And the response field "detail.sounds.0.hasAudio" should equal false
    And the response field "detail.sounds.0.audioUrl" should equal null

  Scenario: A word has ordered segments and the id of /api/words
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": ["30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    Then the response status should be 201
    And I remember the response field "id" as "cat"
    When I GET "/api/library/assets/{{cat}}"
    Then the response status should be 200
    And the response field "id" should equal "{{cat}}"
    And the response field "detail.type" should equal "word"
    And the response field "detail.segments" should be a list of 3 items
    And the response field "detail.segments.0.position" should equal 0
    And the response field "detail.segments.0.sound.graphemeText" should equal "c"
    And the response field "detail.segments.1.sound.graphemeText" should equal "a"
    And the response field "detail.segments.2.position" should equal 2
    And the response field "detail.segments.2.sound.graphemeText" should equal "t"
    And the response field "pronunciation" should equal "c a t"
    When I GET "/api/words/{{cat}}"
    Then the response field "id" should equal "{{cat}}"

  Scenario: A deleted asset and an unknown id are 404; a malformed id is 400
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "gone", "segments": [] }
      """
    And I remember the response field "id" as "gone"
    And I DELETE "/api/words/{{gone}}"
    And I GET "/api/library/assets/{{gone}}"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    When I GET "/api/library/assets/10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I GET "/api/library/assets/not-a-uuid"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Contributors read the detail
    Given I am signed in as a contributor
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response status should be 200
