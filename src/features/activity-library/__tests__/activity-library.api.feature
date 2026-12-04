Feature: /api/activity-library (CLT-132, F6)
  Everyone signed in reads the activity library; nobody changes anything through it. In the mock data Curious Reader
  is the book player (books My Family and The Cat), Feed The Monster a game with English, French and Spanish packs, and
  "letter-trace" a reserved engine slug with no upload.

  Scenario: The tree: engines by title, the book player's books, a game's languages
    Given I am signed in as a contributor
    When I GET "/api/activity-library"
    Then the response status should be 200
    And the response field "engines" should be a list of 3 items
    And the response should match:
      """
      {
        "engines": [
          {
            "slug": "crwp", "title": "Curious Reader", "kind": "book-player", "initialized": true,
            "engine": { "count": 1, "newest": { "version": 1 } },
            "books": [
              {
                "slug": "my-family", "title": "My Family", "initialized": true, "core": { "count": 1 },
                "languages": [{ "langCode": "sw", "languageDisplayName": "Swahili", "lang": { "count": 2, "newest": { "version": 2 } } }]
              },
              {
                "slug": "the-cat", "title": "The Cat", "initialized": true, "core": { "count": 1 },
                "languages": [{ "langCode": "en", "languageDisplayName": "English", "lang": { "count": 1 } }]
              }
            ],
            "languages": []
          },
          {
            "slug": "ftm", "title": "Feed The Monster", "kind": "game", "initialized": true,
            "engine": { "count": 2, "newest": { "version": 2, "versionNotes": "New level map" } },
            "books": [],
            "languages": [
              { "langCode": "en", "languageDisplayName": "English", "lang": { "count": 2, "newest": { "version": 2 } } },
              { "langCode": "fr", "languageDisplayName": "French", "lang": { "count": 2 } },
              { "langCode": "es", "languageDisplayName": "Spanish", "lang": { "count": 1 } }
            ]
          },
          {
            "slug": "letter-trace", "title": "letter-trace", "kind": "game", "initialized": false,
            "engine": { "count": 0, "newest": null }, "books": [], "languages": []
          }
        ]
      }
      """

  Scenario: A game's detail: every engine version newest first, its settings and its requirements in force
    Given I am signed in as a contributor
    When I GET "/api/activity-library/ftm"
    Then the response status should be 200
    And the response field "versions" should be a list of 2 items
    And the response field "versions.0.version" should equal 2
    And the response field "settings.cacheable" should equal true
    And the response field "requirements.source" should equal "built-in"
    And the response field "requirements.revision" should equal null

  Scenario: A book player's detail gives each book its core versions and its requirements
    Given I am signed in as a contributor
    When I GET "/api/activity-library/crwp"
    Then the response status should be 200
    And the response field "requirements" should equal null
    And the response field "books.1.slug" should equal "the-cat"
    And the response field "books.1.versions" should be a list of 1 item
    And the response field "books.1.requirements" should equal null

  Scenario: A game's language tier: its versions, the language app and the library check, even when not published
    The FTM packs of the mock data are not extracted, so the app has problems and is not visible; it is still checked.
    Given I am signed in as a contributor
    When I GET "/api/activity-library/ftm/languages/en"
    Then the response status should be 200
    And the response should match:
      """
      {
        "engine": { "slug": "ftm", "title": "Feed The Monster", "kind": "game" },
        "book": null,
        "language": { "code": "en", "displayName": "English" },
        "app": { "appKey": "ftm", "state": "on", "visible": false },
        "library": { "appId": "ftm::en", "engine": "ftm", "book": null, "status": "blocking", "message": null }
      }
      """
    And the response field "versions" should be a list of 2 items
    And the response field "versions.0.version" should equal 2

  Scenario: A book's language tier names the book and checks the book's app
    Given I am signed in as a contributor
    When I GET "/api/activity-library/crwp/languages/sw?book=my-family"
    Then the response status should be 200
    And the response should match:
      """
      {
        "book": { "slug": "my-family", "title": "My Family" },
        "app": { "appKey": "crwp:my-family" },
        "library": { "appId": "crwp:my-family::sw", "book": "my-family" }
      }
      """

  Scenario Outline: Everyone signed in reads every route
    Given I am signed in as <role>
    When I GET "<url>"
    Then the response status should be 200

    Examples:
      | role          | url                                                |
      | an admin      | /api/activity-library                              |
      | an editor     | /api/activity-library/ftm                          |
      | a contributor | /api/activity-library/crwp/languages/en?book=the-cat |
      | an editor     | /api/activity-library/letter-trace                 |

  Scenario: A bearer token reads it too
    Given I use a bearer "upload" token owned by "contributor@curiouslearning.org"
    When I GET "/api/activity-library"
    Then the response status should be 200

  Scenario: Signed out is 401
    Given I am not signed in
    When I GET "/api/activity-library"
    Then the response status should be 401

  Scenario Outline: Unknown engines and language tiers are 404; malformed ones 400
    Given I am signed in as a contributor
    When I GET "<url>"
    Then the response status should be <status>

    Examples:
      | url                                                   | status |
      | /api/activity-library/nothing-here                    | 404    |
      | /api/activity-library/ftm/languages/sw                | 404    |
      | /api/activity-library/crwp/languages/en               | 404    |
      | /api/activity-library/ftm/languages/en?book=the-cat   | 404    |
      | /api/activity-library/Not_A_Slug                      | 400    |
      | /api/activity-library/ftm/languages/en?book=Not_A_Slug | 400   |

  Scenario: The library has no write route of its own
    Given I am signed in as an admin
    When I POST "/api/activity-library" with:
      """
      {}
      """
    Then the response status should be 404

  Scenario: The changes the page links to stay editor-only
    Given I am signed in as a contributor
    When I GET "/api/activity-library/ftm"
    And I remember the response field "versions.0.id" as "engineVersion"
    And I PATCH "/api/engines/ftm" with:
      """
      { "cacheable": false }
      """
    Then the response status should be 403
    When I PATCH "/api/content-items/{{engineVersion}}" with:
      """
      { "versionNotes": "Changed by a contributor" }
      """
    Then the response status should be 403
    When I DELETE "/api/content-items/{{engineVersion}}"
    Then the response status should be 403
    When I send PUT "/api/languages/en/apps/ftm/state" with the body { "state": "off" }
    Then the response status should be 403
