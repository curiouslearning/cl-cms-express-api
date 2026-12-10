Feature: Language library read API: summary and asset list (spec 019, contract §2)
  One read view over a language's graphemes, phonemes and words (and later syllables and sentences): counts per
  type with missing audio, and a filtered, sorted, paged list. Every write shows in the very next read.
  Seed: English graphemes a-z (10000000-…NN) with phonemes (20000000-…NN) and sounds (30000000-…NN), no words and no
  audio; the registry holds one row per seeded asset.

  Background:
    Given I am signed in as an editor

  Scenario: The summary counts every type and the assets missing audio
    When I GET "/api/library/summary?language=en"
    Then the response status should be 200
    And the response should be exactly:
      """
      { "languageCode": "en",
        "counts": {
          "grapheme": { "total": 26, "missingAudio": 26 },
          "phoneme": { "total": 26, "missingAudio": 26 },
          "syllable": { "total": 0, "missingAudio": 0 },
          "word": { "total": 0, "missingAudio": 0 },
          "sentence": { "total": 0, "missingAudio": 0 },
          "ui_text": { "total": 0, "missingAudio": 0 } },
        "latestSnapshotId": null }
      """

  Scenario: An unknown language has zero of everything
    When I GET "/api/library/summary?language=zz"
    Then the response status should be 200
    And the response field "counts.word.total" should equal 0
    And the response field "counts.grapheme.total" should equal 0
    When I GET "/api/library/assets?language=zz&type=word"
    Then the response status should be 200
    And the response should be exactly:
      """
      { "items": [], "total": 0, "limit": 50, "offset": 0 }
      """

  Scenario: A word created through /api/words is in the very next summary and list, with its key and pronunciation
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "gloss": "a small pet", "tags": ["noun", "animal"],
        "segments": ["30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    Then the response status should be 201
    And I remember the response field "id" as "cat"
    When I GET "/api/library/summary?language=en"
    Then the response field "counts.word.total" should equal 1
    And the response field "counts.word.missingAudio" should equal 1
    When I GET "/api/library/assets?language=en&type=word"
    Then the response field "total" should equal 1
    And the response field "items.0.id" should equal "{{cat}}"
    And the response field "items.0.key" should equal "en.word.cat"
    And the response field "items.0.type" should equal "word"
    And the response field "items.0.text" should equal "cat"
    And the response field "items.0.gloss" should equal "a small pet"
    And the response field "items.0.tags" should equal ["noun", "animal"]
    And the response field "items.0.pronunciation" should equal "c a t"
    And the response field "items.0.audioState" should equal "missing"
    And the response field "items.0.audioUrl" should equal null
    And the response field "items.0.soundsTotal" should equal null
    And the response field "items.0.usedByApps" should equal []

  Scenario: Audio filter and state follow an upload at once
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002"] }
      """
    And I remember the response field "id" as "ab"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{ab}}/audio"
    And I GET "/api/library/assets?language=en&type=word&audio=linked"
    Then the response field "total" should equal 1
    And the response field "items.0.audioState" should equal "linked"
    And the response field "items.0.audioUrl" should equal "/api/words/{{ab}}/audio"
    When I GET "/api/library/assets?language=en&type=word&audio=missing"
    Then the response field "total" should equal 0
    When I GET "/api/library/summary?language=en"
    Then the response field "counts.word.missingAudio" should equal 0

  Scenario: A grapheme is linked when every sound has audio; a phoneme when a sound using it has
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/library/assets?language=en&type=grapheme&audio=linked"
    Then the response field "total" should equal 1
    And the response field "items.0.text" should equal "a"
    And the response field "items.0.soundsWithAudio" should equal 1
    And the response field "items.0.soundsTotal" should equal 1
    And the response field "items.0.audioUrl" should equal null
    When I GET "/api/library/assets?language=en&type=phoneme&audio=linked"
    Then the response field "total" should equal 1
    And the response field "items.0.text" should equal "a"
    When I GET "/api/library/summary?language=en"
    Then the response field "counts.grapheme.missingAudio" should equal 25
    And the response field "counts.phoneme.missingAudio" should equal 25

  Scenario: A grapheme without sounds is missing audio
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "en", "text": "ng" }
      """
    And I GET "/api/library/assets?language=en&type=grapheme&q=ng"
    Then the response field "items.0.audioState" should equal "missing"
    And the response field "items.0.soundsTotal" should equal 0
    And the response field "items.0.key" should equal "en.grapheme.ng"

  Scenario: A phoneme carries its IPA as the pronunciation
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "ipa": "æ" }
      """
    And I GET "/api/library/assets?language=en&type=phoneme&q=a"
    Then the response field "items.0.pronunciation" should equal "æ"
    When I GET "/api/library/assets?language=en&type=phoneme&q=b"
    Then the response field "items.0.pronunciation" should equal null

  Scenario: Search, tag, sort and paging
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "bed", "tags": ["noun"], "segments": [] }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "Bat", "tags": ["noun", "animal"], "segments": [] }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "run", "tags": ["verb"], "segments": [] }
      """
    And I GET "/api/library/assets?language=en&type=word"
    Then the response field "total" should equal 3
    And the response field "items.0.text" should equal "Bat"
    And the response field "items.1.text" should equal "bed"
    And the response field "items.2.text" should equal "run"
    When I GET "/api/library/assets?language=en&type=word&q=B"
    Then the response field "total" should equal 2
    When I GET "/api/library/assets?language=en&type=word&tag=noun"
    Then the response field "total" should equal 2
    When I GET "/api/library/assets?language=en&type=grapheme&tag=nothing&limit=3"
    Then the response field "total" should equal 26
    And the response field "items" should be a list of 3 items
    When I GET "/api/library/assets?language=en&type=word&limit=1&offset=1"
    Then the response field "total" should equal 3
    And the response field "items.0.text" should equal "bed"
    And the response field "limit" should equal 1
    And the response field "offset" should equal 1
    When I GET "/api/library/assets?language=en&type=word&sort=updatedAt"
    Then the response status should be 200
    And the response field "total" should equal 3

  Scenario Outline: Bad queries are 400
    When I GET "<url>"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | url                                                      |
      | /api/library/summary                                     |
      | /api/library/summary?language=                           |
      | /api/library/assets?type=word                            |
      | /api/library/assets?language=en                          |
      | /api/library/assets?language=en&type=widget              |
      | /api/library/assets?language=en&type=word&audio=maybe    |
      | /api/library/assets?language=en&type=word&sort=size      |
      | /api/library/assets?language=en&type=word&limit=0        |
      | /api/library/assets?language=en&type=word&limit=201      |
      | /api/library/assets?language=en&type=word&offset=-1      |

  Scenario: Contributors read; nobody anonymous does
    Given I am signed in as a contributor
    When I GET "/api/library/summary?language=en"
    Then the response status should be 200
    When I GET "/api/library/assets?language=en&type=grapheme&limit=1"
    Then the response status should be 200
    Given I am not signed in
    When I GET "/api/library/summary?language=en"
    Then the response status should be 401

  Scenario: Reading never changes the asset's update time
    When I GET "/api/library/assets?language=en&type=grapheme&limit=1"
    And I remember the response field "items.0.updatedAt" as "before"
    And I GET "/api/library/summary?language=en"
    And I GET "/api/library/assets?language=en&type=grapheme&limit=1"
    Then the response field "items.0.updatedAt" should be the remembered "before"
