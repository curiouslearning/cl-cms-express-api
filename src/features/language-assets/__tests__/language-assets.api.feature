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
