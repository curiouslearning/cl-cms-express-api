Feature: Library snapshots (spec 019, contract §3)
  A snapshot freezes a language's library: one item per asset of every type, with the content fingerprint and the
  audio fingerprint taken from the stored metadata (no audio file is read). The same library gives the latest snapshot
  again (`unchanged`); any change gives the next number of the UTC day. Snapshots are immutable. "haitian-creole" starts
  with no assets; the ids carry today's date, so these scenarios match the id's shape.

  Background:
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "haitian-creole", "text": "kay", "segments": [] }
      """
    And I remember the response field "id" as "kay"
    And I POST "/api/syllables" with:
      """
      { "languageCode": "haitian-creole", "text": "ba" }
      """
    And I remember the response field "id" as "ba"
    And I POST "/api/sentences" with:
      """
      { "languageCode": "haitian-creole", "text": "Mwen manje" }
      """
    And I remember the response field "id" as "manje"

  Scenario: Creating a snapshot copies every asset of every type
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/library/snapshots/haitian-creole-[0-9]{4}-[0-9]{2}-[0-9]{2}\.1$"
    And the response field "id" should match "^haitian-creole-[0-9]{4}-[0-9]{2}-[0-9]{2}\.1$"
    And the response field "unchanged" should equal false
    And the response field "languageCode" should equal "haitian-creole"
    And the response field "n" should equal 1
    And the response field "assetCount" should equal 3
    And the response field "counts" should equal { "grapheme": 0, "phoneme": 0, "syllable": 1, "word": 1, "sentence": 1, "ui_text": 0 }
    And the response field "createdBy" should match "@"
    And the response field "digest" should match "^[0-9a-f]{64}$"
    And the response field "items" should be a list of 3 items
    And the response field "items.0.type" should equal "sentence"
    And the response field "items.0.key" should equal "haitian-creole.sentence.mwen-manje"
    And the response field "items.0.assetId" should equal "{{manje}}"
    And the response field "items.0.text" should equal "Mwen manje"
    And the response field "items.0.contentFingerprint" should match "^[0-9a-f]{64}$"
    And the response field "items.0.audioFingerprint" should equal null
    And the response field "items.1.type" should equal "syllable"
    And the response field "items.2.type" should equal "word"

  Scenario: The audio fingerprint is the stored one, with no object read
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{kay}}/audio"
    And I remember the stored fingerprint of the word "{{kay}}" as "kayfp"
    And I PUT a "audio/ogg" file of 500 bytes to "/api/syllables/{{ba}}/audio"
    And I remember the stored fingerprint of the syllable "{{ba}}" as "bafp"
    And the object store counts its reads
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response status should be 201
    And the response field "items.0.audioFingerprint" should equal null
    And the response field "items.1.audioFingerprint" should equal "{{bafp}}"
    And the response field "items.2.audioFingerprint" should equal "{{kayfp}}"
    And the object store should have been read 0 times

  Scenario: The same library gives the latest snapshot again
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    And I remember the response field "id" as "first"
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response status should be 200
    And the response field "unchanged" should equal true
    And the response field "id" should equal "{{first}}"
    When I GET "/api/library/snapshots?language=haitian-creole"
    Then the response field "total" should equal 1

  Scenario: Editing text, replacing the audio with other bytes or deleting an asset gives the next number
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    And I remember the response field "id" as "first"
    And I PATCH "/api/syllables/{{ba}}" with:
      """
      { "text": "be" }
      """
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response status should be 201
    And the response field "id" should match "\.2$"
    And the response field "items.1.text" should equal "be"
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{kay}}/audio"
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response field "id" should match "\.3$"
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/words/{{kay}}/audio"
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response field "id" should match "\.4$"
    When I DELETE "/api/sentences/{{manje}}"
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response field "id" should match "\.5$"
    And the response field "assetCount" should equal 2
    When I GET "/api/library/snapshots/{{first}}"
    Then the response field "assetCount" should equal 3
    And the response field "items.1.text" should equal "ba"

  Scenario: Replacing the audio is a change, even with an identical file: it is another recording (Git Issue #39)
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{kay}}/audio"
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{kay}}/audio"
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response status should be 201
    And the response field "unchanged" should equal false

  Scenario: A snapshot read after edits is unchanged; latest, by id and the list
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    And I remember the response field "id" as "first"
    And I PATCH "/api/syllables/{{ba}}" with:
      """
      { "text": "be" }
      """
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    And I remember the response field "id" as "second"
    And I GET "/api/library/snapshots/{{first}}"
    Then the response status should be 200
    And the response field "id" should equal "{{first}}"
    And the response field "items.1.text" should equal "ba"
    When I GET "/api/library/snapshots/latest?language=haitian-creole"
    Then the response status should be 200
    And the response field "id" should equal "{{second}}"
    When I GET "/api/library/snapshots?language=haitian-creole"
    Then the response field "total" should equal 2
    And the response field "limit" should equal 50
    And the response field "items.0.id" should equal "{{second}}"
    And the response field "items.1.id" should equal "{{first}}"
    And the response field "items.0.counts.syllable" should equal 1
    And the response should not have the field "items.0.items"
    When I GET "/api/library/snapshots?language=haitian-creole&limit=1&offset=1"
    Then the response field "items" should be a list of 1 item
    And the response field "items.0.id" should equal "{{first}}"
    When I GET "/api/library/summary?language=haitian-creole"
    Then the response field "latestSnapshotId" should equal "{{second}}"

  Scenario: Unknown snapshots, no snapshot yet and bad queries
    When I GET "/api/library/snapshots/haitian-creole-2020-01-01.1"
    Then the response status should be 404
    When I GET "/api/library/snapshots/not-an-id!"
    Then the response status should be 404
    When I GET "/api/library/snapshots/latest?language=haitian-creole"
    Then the response status should be 404
    When I GET "/api/library/snapshots/latest"
    Then the response status should be 400
    When I GET "/api/library/snapshots"
    Then the response status should be 400
    When I GET "/api/library/snapshots?language=haitian-creole&limit=0"
    Then the response status should be 400
    When I GET "/api/library/summary?language=haitian-creole"
    Then the response field "latestSnapshotId" should equal null

  Scenario Outline: A blank or unknown language, or a bad body, is a 400
    When I POST "/api/library/snapshots" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | body                                  |
      | { "languageCode": "" }                |
      | { "languageCode": "zz" }              |
      | {}                                    |
      | { "languageCode": "en", "x": 1 }      |

  Scenario: Contributors read snapshots but cannot create them
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    And I remember the response field "id" as "first"
    Given I am signed in as a contributor
    When I GET "/api/library/snapshots/{{first}}"
    Then the response status should be 200
    When I GET "/api/library/snapshots/latest?language=haitian-creole"
    Then the response status should be 200
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    Then the response status should be 403

  Scenario: A contributor never sees who created a snapshot; an editor does
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    And I remember the response field "id" as "first"
    Then the response field "createdBy" should match "@"
    When I GET "/api/library/snapshots/{{first}}"
    Then the response field "createdBy" should match "@"
    When I GET "/api/library/snapshots?language=haitian-creole"
    Then the response field "items.0.createdBy" should match "@"
    Given I am signed in as a contributor
    When I GET "/api/library/snapshots/{{first}}"
    Then the response field "createdBy" should equal null
    When I GET "/api/library/snapshots/latest?language=haitian-creole"
    Then the response field "createdBy" should equal null
    When I GET "/api/library/snapshots?language=haitian-creole"
    Then the response field "items.0.createdBy" should equal null

  Scenario: A language with snapshots cannot be deleted
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "haitian-creole" }
      """
    And I DELETE "/api/words/{{kay}}"
    And I DELETE "/api/syllables/{{ba}}"
    And I DELETE "/api/sentences/{{manje}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error message should mention "has library snapshots, which are never deleted"
