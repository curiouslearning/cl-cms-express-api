Feature: GET /api/languages/{code}/worklist (Git Issue #41, F5)
  The wiring: the real library, app list and checks, and the audio routes that take an item off the list. The rules are
  in `recording-worklist.service.feature`. In the mock data, English has the letters a to z without recordings, and Feed
  The Monster's built-in list wants every letter recorded; the game's own title there is an override, which `db:seed`
  does not load, so the scenario that reads it stores it first. Reviewers are refused by
  `src/shared/http/__tests__/reviewer-access.api.feature`.

  Scenario: A contributor reads what English still needs, with the game that needs it
    Given I am signed in as a contributor
    And the language app overrides of the mock data are stored
    And the language "en" can be published with the app "ftm"
    When I GET "/api/languages/EN/worklist?type=grapheme&neededBy=ftm::en&limit=1"
    Then the response status should be 200
    And the response should match:
      """
      {
        "languageCode": "en",
        "counts": { "grapheme": 26 },
        "items": [{
          "id": "10000000-0000-4000-8000-000000000001", "key": "en.grapheme.a", "type": "grapheme", "text": "a",
          "neededBy": [{ "appId": "ftm::en" }], "pendingDraft": null,
          "sounds": [{ "id": "30000000-0000-4000-8000-000000000001", "pendingDraft": false }]
        }],
        "total": 26, "limit": 1, "offset": 0
      }
      """
    And the response field "games.0" should equal { "appId": "ftm::en", "title": "Feed The Monster (English)", "status": "blocking", "message": null, "short": 212, "toRecord": 26, "notInLibrary": 186 }

  Scenario: An editor's upload takes the item off the list; a token's stays on it as a draft (R-58)
    Given I am signed in as an editor
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    When I GET "/api/languages/en/worklist?type=grapheme&limit=1"
    Then the response field "counts.grapheme" should equal 25
    And the response field "items.0.key" should equal "en.grapheme.b"
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio"
    When I GET "/api/languages/en/worklist?type=grapheme&limit=1"
    Then the response field "counts.grapheme" should equal 25
    And the response field "items.0.key" should equal "en.grapheme.b"
    And the response field "items.0.sounds.0.pendingDraft" should equal true

  Scenario: What a game asks for beyond the library is to be created; an editor's new item takes one off and is to be recorded
    Given I am signed in as an editor
    And the language "en" can be published with the app "ftm"
    When I GET "/api/languages/en/worklist?type=word"
    Then the response should match:
      """
      { "toCreate": [{ "type": "word", "upTo": 180, "tag": "ftm", "maxTextLength": null, "neededBy": [{ "appId": "ftm::en" }] }] }
      """
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "zebra", "segments": [], "tags": ["ftm"] }
      """
    Then the response status should be 201
    When I GET "/api/languages/en/worklist?type=word&neededBy=ftm::en"
    Then the response field "toCreate.0.upTo" should equal 179
    And the response field "items.0.text" should equal "zebra"

  Scenario: An unknown language is not found
    Given I am signed in as a contributor
    When I GET "/api/languages/xx/worklist"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: A type that takes no recording is refused
    Given I am signed in as a contributor
    When I GET "/api/languages/en/worklist?type=phoneme"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Signed out, the worklist is refused
    Given I am not signed in
    When I GET "/api/languages/en/worklist"
    Then the response status should be 401

  Scenario Outline: A game that is not switched on, and a page over 200, are refused naming the parameter
    Given I am signed in as a contributor
    When I GET "/api/languages/en/worklist?<query>"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["<path>"]

    Examples:
      | query             | path     |
      | neededBy=nope::en | neededBy |
      | limit=201         | limit    |

  Scenario: An editor's upload takes a word off the list
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "zebra", "segments": [] }
      """
    Then the response status should be 201
    Given I remember the response field "id" as "word"
    When I GET "/api/languages/en/worklist?type=word&limit=200"
    Then the response field "items" should contain an item with "text" equal to "zebra"
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{word}}/audio"
    Then the response status should be 200
    When I GET "/api/languages/en/worklist?type=word&limit=200"
    Then the response field "items" should equal []
