Feature: Syllables and sentences as reference kinds (Git Issue #114, specs/114-reference-kinds contract §3, §5)
  A gameplay document can reference a syllable or a sentence of its language, as it references a grapheme, word or
  sound: the save checks and resolves it, the public document carries `{ type, id, text, audioUrl }` with a link a game
  plays without credentials, a changed target flags the reference, and the library lists the usage and refuses to
  delete a referenced item (409 REFERENCED).

  Background:
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      {
        "name": "Reading Game", "url": "https://reading.example.org/",
        "definition": {
          "format": "cms-definition/1", "schemaVersion": "1.0.0",
          "root": { "type": "object", "fields": [
            { "key": "syllable", "node": { "type": "reference", "to": ["syllable"] } },
            { "key": "sentence", "node": { "type": "reference", "to": ["sentence"] } },
            { "key": "any", "node": { "type": "array", "items": { "type": "reference", "to": ["grapheme", "syllable", "sentence"] } } }
          ] }
        }
      }
      """
    Then the response status should be 201
    And I remember the response field "id" as "game"
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ka" }
      """
    And I remember the response field "id" as "ka"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "The cat sat.", "gloss": "A cat sat down." }
      """
    And I remember the response field "id" as "sat"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "fr", "text": "Le chat." }
      """
    And I remember the response field "id" as "chat"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{sat}}/audio"

  Scenario: A document referencing a syllable and a sentence is served resolved, and the recording plays without credentials
    When I POST "/api/apps/{{game}}/contents" with:
      """
      { "name": "Level 1", "langCode": "en", "data": {
        "syllable": { "type": "syllable", "id": "{{ka}}" },
        "sentence": { "type": "sentence", "id": "{{sat}}" },
        "any": [ { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" }, { "type": "syllable", "id": "{{ka}}" } ] } }
      """
    Then the response status should be 201
    And the response field "data.sentence" should equal { "type": "sentence", "id": "{{sat}}" }
    And I remember the response field "id" as "level"
    When I GET "/api/public/contents/{{level}}" without credentials
    Then the response status should be 200
    And the response should validate against the public schema of revision 1 of the app "{{game}}"
    And the response field "syllable" should equal { "type": "syllable", "id": "{{ka}}", "text": "ka", "audioUrl": null }
    And the response field "sentence.type" should equal "sentence"
    And the response field "sentence.text" should equal "The cat sat."
    And the response field "sentence.audioUrl" should end with "/api/public/sentences/{{sat}}/audio"
    And the response field "any.0.type" should equal "grapheme"
    And the response field "any.1.text" should equal "ka"
    When I GET the file at the response field "sentence.audioUrl" without credentials
    Then the response status should be 200
    And the response body should be the uploaded bytes

  Scenario: A missing syllable and a sentence of another language are refused
    When I POST "/api/apps/{{game}}/contents" with:
      """
      { "name": "Bad", "langCode": "en", "data": {
        "syllable": { "type": "syllable", "id": "{{sat}}" },
        "sentence": { "type": "sentence", "id": "{{chat}}" } } }
      """
    Then the response status should be 422
    And the error code should be "CONTENT_INVALID"
    And the response field "error.details" should equal [ { "path": "/syllable", "code": "REFERENCE_NOT_FOUND", "message": "There is no syllable {{sat}}" }, { "path": "/sentence", "code": "REFERENCE_WRONG_LANGUAGE", "message": "The sentence {{chat}} does not belong to the language \"en\"" } ]

  Scenario: A changed sentence flags the reference; a re-resolve serves the new text
    When I POST "/api/apps/{{game}}/contents" with:
      """
      { "name": "Level 2", "langCode": "en", "data": { "sentence": { "type": "sentence", "id": "{{sat}}" }, "syllable": { "type": "syllable", "id": "{{ka}}" } } }
      """
    And I remember the response field "id" as "level"
    When I GET "/api/apps/{{game}}/contents/{{level}}"
    Then the response field "outdatedReferences" should equal []
    When I PATCH "/api/sentences/{{sat}}" with:
      """
      { "text": "The cat ran." }
      """
    And I PUT a "audio/mpeg" file of 500 bytes to "/api/syllables/{{ka}}/audio"
    And I GET "/api/apps/{{game}}/contents/{{level}}"
    Then the response field "referencesOutdated" should equal true
    And the response field "outdatedReferences" should equal [ { "path": "/sentence", "type": "sentence", "id": "{{sat}}", "reason": "changed" }, { "path": "/syllable", "type": "syllable", "id": "{{ka}}", "reason": "changed" } ]
    When I GET "/api/public/contents/{{level}}" without credentials
    Then the response field "sentence.text" should equal "The cat sat."
    When I POST "/api/apps/{{game}}/contents/{{level}}/resolve"
    Then the response status should be 200
    And the response field "outdatedReferences" should equal []
    When I GET "/api/public/contents/{{level}}" without credentials
    Then the response field "sentence.text" should equal "The cat ran."
    And the response field "syllable.audioUrl" should end with "/api/public/syllables/{{ka}}/audio"

  Scenario: Usages list the documents that reference a syllable or sentence, and the library names the app
    When I POST "/api/apps/{{game}}/contents" with:
      """
      { "name": "Level 3", "langCode": "en", "data": { "sentence": { "type": "sentence", "id": "{{sat}}" }, "any": [ { "type": "syllable", "id": "{{ka}}" } ] } }
      """
    And I remember the response field "id" as "level"
    When I GET "/api/sentences/{{sat}}/usages"
    Then the response should be a list of 1 item
    And the response field "0.contentId" should equal "{{level}}"
    And the response field "0.appName" should equal "Reading Game"
    And the response field "0.references" should equal [ { "path": "/sentence", "type": "sentence", "id": "{{sat}}" } ]
    When I GET "/api/syllables/{{ka}}/usages"
    Then the response field "0.references" should equal [ { "path": "/any/0", "type": "syllable", "id": "{{ka}}" } ]
    When I GET "/api/sentences/{{chat}}/usages"
    Then the response should be a list of 0 items
    When I GET "/api/library/assets?language=en&type=sentence&usedBy=any"
    Then the response field "total" should equal 1
    And the response field "items.0.usedByApps" should equal [ { "appId": "{{game}}", "appName": "Reading Game" } ]
    When I GET "/api/library/assets?language=en&type=syllable&usedBy={{game}}"
    Then the response field "total" should equal 1

  Scenario: A referenced syllable or sentence cannot be deleted until no live document references it
    When I POST "/api/apps/{{game}}/contents" with:
      """
      { "name": "Level 4", "langCode": "en", "data": { "sentence": { "type": "sentence", "id": "{{sat}}" }, "syllable": { "type": "syllable", "id": "{{ka}}" } } }
      """
    And I remember the response field "id" as "level"
    When I DELETE "/api/sentences/{{sat}}"
    Then the response status should be 409
    And the error code should be "REFERENCED"
    And the response field "error.details" should equal { "contentCount": 1 }
    When I DELETE "/api/syllables/{{ka}}"
    Then the response status should be 409
    And the error code should be "REFERENCED"
    When I GET "/api/sentences/{{sat}}/audio"
    Then the response status should be 200
    When I DELETE "/api/apps/{{game}}/contents/{{level}}"
    Then the response status should be 204
    When I DELETE "/api/sentences/{{sat}}"
    Then the response status should be 204
    When I DELETE "/api/syllables/{{ka}}"
    Then the response status should be 204
