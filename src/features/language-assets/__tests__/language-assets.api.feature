Feature: GET /api/languages/{code}/assets (CLT-130, F25)
  Anyone signed in reads a language's asset set and the check of each app the language publishes. In the mock data,
  English has the letters a to z without recordings, and Feed The Monster's built-in list wants every letter recorded.

  Scenario: A language that publishes Feed The Monster lists its letters by key, and the app's check
    Given I am signed in as a contributor
    And the language "en" can be published with the app "ftm"
    When I GET "/api/languages/en/assets"
    Then the response status should be 200
    And the response should match:
      """
      {
        "langCode": "en",
        "published": true,
        "apps": [{ "appId": "ftm::en", "engine": "ftm", "book": null, "status": "blocking", "message": null }]
      }
      """
    And the response field "assets" should be a list of 26 items
    And the response field "assets.0" should equal { "key": "en.grapheme.a", "type": "grapheme", "size": 0 }
    And the response field "assets.25" should equal { "key": "en.grapheme.z", "type": "grapheme", "size": 0 }
    And the response field "estimate.bytes" should equal 0

  Scenario: A problem found in a letter changes neither the check nor the set (Git Issue #40)
    Given I am signed in as an editor
    And the language "en" can be published with the app "ftm"
    When I GET "/api/languages/en/assets"
    And I remember the response field "apps" as the JSON "apps"
    And I remember the response field "assets" as the JSON "assets"
    And I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "problemFound", "comment": "wrong picture" }
      """
    Then the response status should be 201
    When I GET "/api/languages/en/assets"
    Then the response field "apps" should be exactly the remembered JSON "apps"
    And the response field "assets" should be exactly the remembered JSON "assets"

  Scenario: A letter's size is its picture plus its sounds, and the estimate adds up the set
    Given I am signed in as an editor
    And the language "en" can be published with the app "ftm"
    When I PUT a "image/png" file of 300 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/languages/en/assets"
    Then the response status should be 200
    And the response field "assets.0" should equal { "key": "en.grapheme.a", "type": "grapheme", "size": 1300 }
    And the response field "assets.1" should equal { "key": "en.grapheme.b", "type": "grapheme", "size": 0 }
    And the response field "estimate.bytes" should equal 1300
    And the response field "estimate.unknownSizes" should equal 0

  Scenario: A language whose apps are not ready has no visible app to check
    Given I am signed in as a contributor
    When I GET "/api/languages/en/assets"
    Then the response status should be 200
    And the response field "apps" should be a list of 0 items
    And the response field "published" should equal false
    And the response field "assets" should be a list of 0 items

  Scenario: Without a published app, the set holds what the language's live content points at, and nothing else
    Live content points at the word "ed", the letter h and a sound of the letter i (a sound counts as its letter, PIN
    P9). The word "be" and the other letters are in the library, but nothing points at them.
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      {
        "name": "Reference Game", "url": "https://refs.example.org/",
        "definition": {
          "format": "cms-definition/1", "schemaVersion": "1.0.0",
          "root": { "type": "object", "fields": [
            { "key": "letter", "node": { "type": "reference", "to": ["grapheme"] } },
            { "key": "word", "node": { "type": "reference", "to": ["word"] } },
            { "key": "sound", "node": { "type": "reference", "to": ["sound"] } }
          ] }
        }
      }
      """
    Then the response status should be 201
    And I remember the response field "id" as "refs"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ed", "segments": ["30000000-0000-4000-8000-000000000005", "30000000-0000-4000-8000-000000000004"] }
      """
    And I remember the response field "id" as "ed"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "be", "segments": ["30000000-0000-4000-8000-000000000002", "30000000-0000-4000-8000-000000000005"] }
      """
    Then the response status should be 201
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      {
        "name": "Levels", "langCode": "en",
        "data": {
          "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000008" },
          "word": { "type": "word", "id": "{{ed}}" },
          "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000009" }
        }
      }
      """
    Then the response status should be 201
    Given I am signed in as a contributor
    When I GET "/api/languages/en/assets"
    Then the response status should be 200
    And the response field "apps" should be a list of 0 items
    And the response field "assets" should equal [ { "key": "en.grapheme.h", "type": "grapheme", "size": 0 }, { "key": "en.grapheme.i", "type": "grapheme", "size": 0 }, { "key": "en.word.ed", "type": "word", "size": 0 } ]

  Scenario: Syllables and sentences that live content points at join the set (Git Issue #114)
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      {
        "name": "Reading Game", "url": "https://reading.example.org/",
        "definition": {
          "format": "cms-definition/1", "schemaVersion": "1.0.0",
          "root": { "type": "object", "fields": [
            { "key": "lines", "node": { "type": "array", "items": { "type": "reference", "to": ["syllable", "sentence"] } } }
          ] }
        }
      }
      """
    Then the response status should be 201
    And I remember the response field "id" as "game"
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ka" }
      """
    And I remember the response field "id" as "ka"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "The cat sat." }
      """
    And I remember the response field "id" as "sat"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "Nobody reads this." }
      """
    Then the response status should be 201
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{sat}}/audio"
    When I POST "/api/apps/{{game}}/contents" with:
      """
      { "name": "Lines", "langCode": "en", "data": { "lines": [ { "type": "sentence", "id": "{{sat}}" }, { "type": "syllable", "id": "{{ka}}" } ] } }
      """
    Then the response status should be 201
    When I GET "/api/languages/en/assets"
    Then the response status should be 200
    And the response field "assets" should equal [ { "key": "en.sentence.the-cat-sat", "type": "sentence", "size": 1000 }, { "key": "en.syllable.ka", "type": "syllable", "size": 0 } ]

  Scenario: A code in capitals reads the language, as on the other language routes
    Given I am signed in as a contributor
    When I GET "/api/languages/EN/assets"
    Then the response status should be 200
    And the response field "langCode" should equal "en"

  Scenario: A malformed code is refused before any language is looked up
    Given I am signed in as a contributor
    When I GET "/api/languages/a_b/assets"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: An unknown language is not found
    Given I am signed in as an editor
    When I GET "/api/languages/xx/assets"
    Then the response status should be 404
    And the error message should mention "Unknown language"

  Scenario: Signed out, the asset set is refused
    Given I am not signed in
    When I GET "/api/languages/en/assets"
    Then the response status should be 401

  Scenario: The asset set follows the language manifest: a game switched off there is not checked (#121 T018)
    Given I am signed in as an editor
    And the language "en" can be published with the app "ftm"
    And I GET "/api/game-manifests/language/en"
    And I remember the response field "id" as "en"
    And I PATCH "/api/game-manifests/{{en}}/entries/ftm" with:
      """
      { "enabled": false }
      """
    When I GET "/api/languages/en/assets"
    Then the response status should be 200
    And the response field "published" should equal false
    And the response field "apps" should be a list of 0 items
