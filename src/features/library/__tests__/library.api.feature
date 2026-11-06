Feature: Language library end to end (spec 019 quickstart, steps 2 to 8)
  One walk through the library as the frontend uses it: create assets, see them at once in the summary and the list,
  add audio, snapshot, change and snapshot again, and read where a word is used. Seed: English letters a-z (26 graphemes
  and 26 phonemes) and no words.

  Scenario: Create, find, voice, snapshot and trace a word
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "book", "segments": [], "gloss": "a set of pages", "tags": ["noun"] }
      """
    Then the response status should be 201
    And I remember the response field "id" as "book"
    When I GET "/api/library/summary?language=en"
    Then the response field "counts.word.total" should equal 1
    And the response field "latestSnapshotId" should equal null
    When I GET "/api/library/assets?language=en&type=word&audio=missing&q=boo"
    Then the response field "total" should equal 1
    And the response field "items.0.key" should equal "en.word.book"
    And the response field "items.0.gloss" should equal "a set of pages"
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{book}}/audio"
    And I GET "/api/library/assets?language=en&type=word&audio=linked&q=boo"
    Then the response field "total" should equal 1
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I remember the response field "id" as "ba"
    And I PUT a "audio/mpeg" file of 500 bytes to "/api/syllables/{{ba}}/audio"
    Then the response field "hasAudio" should equal true
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "en" }
      """
    Then the response status should be 201
    And the response field "unchanged" should equal false
    And the response field "id" should match "\.1$"
    And the response field "assetCount" should equal 54
    And I remember the response field "id" as "first"
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "en" }
      """
    Then the response status should be 200
    And the response field "unchanged" should equal true
    And the response field "id" should equal "{{first}}"
    When I PATCH "/api/words/{{book}}" with:
      """
      { "gloss": "pages bound together" }
      """
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "en" }
      """
    Then the response status should be 201
    And the response field "id" should match "\.2$"
    When I GET "/api/library/summary?language=en"
    Then the response field "latestSnapshotId" should match "\.2$"

  Scenario: A word a game content references shows where it is used; an unknown app is a 400
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Word Game", "url": "https://words.example.org/",
        "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0",
          "root": { "type": "object", "fields": [ { "key": "word", "node": { "type": "reference", "to": ["word"] } } ] } } }
      """
    Then the response status should be 201
    And I remember the response field "id" as "game"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "tree", "segments": [] }
      """
    And I remember the response field "id" as "tree"
    And I POST "/api/apps/{{game}}/contents" with:
      """
      { "name": "Trees", "langCode": "en", "data": { "word": { "type": "word", "id": "{{tree}}" } } }
      """
    Then the response status should be 201
    When I GET "/api/library/assets/{{tree}}"
    Then the response status should be 200
    And the response field "usedBy.0.appName" should equal "Word Game"
    And the response field "usedBy.0.contents.0.contentName" should equal "Trees"
    And the response field "usedBy.0.contents.0.references.0.path" should equal "/word"
    When I GET "/api/library/assets?language=en&type=word&usedBy=any"
    Then the response field "total" should equal 1
    When I GET "/api/library/assets?language=en&type=word&usedBy=10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 400
    And the response field "error.details.0.path" should equal ["usedBy"]
