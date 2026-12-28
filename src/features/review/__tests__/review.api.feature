Feature: A reviewer's reads through HTTP (Git Issue #61)
  /api/review: the wiring over the seeded library and games. Who may call what is checked for every route in
  `src/shared/http/__tests__/reviewer-access.api.feature`.

  Background:
    Given the language app overrides of the mock data are stored

  Scenario: An asset reviewer reads the syllables and letters of their language, and hears the recording
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I remember the response field "id" as "ba"
    And I PUT a "audio/mpeg" file of 500 bytes to "/api/syllables/{{ba}}/audio"
    Then the response status should be 200
    Given a reviewer "asset-reviewer" of "en" is signed in
    When I GET "/api/review/languages"
    Then the response status should be 200
    And the response should match:
      """
      [{ "code": "en", "displayName": "English" }]
      """
    When I GET "/api/review/assets?language=en&type=syllable&limit=1"
    Then the response status should be 200
    And the response field "total" should equal 1
    And the response field "items.0.text" should equal "ba"
    And the response field "items.0.usedByApps" should be absent
    When I GET the file at the response field "items.0.recordings.0.audioUrl" without credentials
    Then the response status should be 200
    When I GET "/api/review/assets?language=en&type=grapheme&limit=1"
    Then the response status should be 200
    And the response field "items.0.type" should equal "grapheme"
    And the response field "items.0.recordings.0.label" should equal "a"

  Scenario: A game reviewer reads what the last Publish made live, not what staff changed since
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    And I GET "/api/game-manifests/language/es"
    And the language manifest of "es" is in "qa"
    And I POST "/api/revisions"
    And a new ready version of the "ftm" engine pack is uploaded as "newEngine"
    Then the response status should be 201
    When I GET "/api/game-manifests/language/es"
    And I remember the response field "id" as "es"
    And I send PUT "/api/game-manifests/{{es}}/entries/ftm/pins/engine" with the body { "itemId": "{{newEngine}}" }
    And I send PUT "/api/languages/es/apps/ftm/title" with the body { "title": "Alimenta al monstruo" }
    Then the response status should be 200
    Given a reviewer "game-reviewer" of "es" is signed in
    When I GET "/api/review/games?language=es"
    Then the response status should be 200
    And the response should be a list of 1 items
    And the response field "0.appKey" should equal "ftm"
    And the response field "0.title" should equal "Feed The Monster"
    And the response field "0.packs.0.kind" should equal "engine"
    And I remember the response field "0.packs.0.version" as "publishedEngine"
    Given I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    Given a reviewer "game-reviewer" of "es" is signed in
    When I GET "/api/review/games?language=es"
    Then the response field "0.title" should equal "Alimenta al monstruo"
    And the response field "0.packs.0.version" should differ from the remembered "publishedEngine"

  Scenario: After a rollback a game reviewer reads the restored games
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    And I GET "/api/game-manifests/language/es"
    And the language manifest of "es" is in "qa"
    And I POST "/api/revisions"
    And I send PUT "/api/languages/es/apps/ftm/title" with the body { "title": "Alimenta al monstruo" }
    And I POST "/api/revisions"
    And I POST "/api/revisions/1/rollback"
    Then the response status should be 201
    Given a reviewer "game-reviewer" of "es" is signed in
    When I GET "/api/review/games?language=es"
    Then the response field "0.title" should equal "Feed The Monster"

  Scenario: A game reviewer sees no game of a language that is only in QA, or before anything is published
    Given the language "en" can be published with the app "ftm"
    And the language manifest of "en" is in "qa"
    And a reviewer "game-reviewer" of "en" is signed in
    When I GET "/api/review/games?language=en"
    Then the response status should be 200
    And the response should be a list of 0 items
    Given the language manifest of "en" is in "development"
    And the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    And I GET "/api/game-manifests/language/es"
    And the language manifest of "es" is in "qa"
    When I POST "/api/revisions"
    Then the response status should be 201
    Given the language manifest of "en" is in "qa"
    And a reviewer "game-reviewer" of "en" is signed in
    When I GET "/api/review/games?language=en"
    Then the response status should be 200
    And the response should be a list of 0 items

  Scenario: A language retired after the Publish shows no games
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    And I GET "/api/game-manifests/language/es"
    And the language manifest of "es" is in "qa"
    And I POST "/api/revisions"
    And I send POST "/api/languages/es/status" with the body { "status": "retired" }
    Then the response status should be 200
    Given a reviewer "game-reviewer" of "es" is signed in
    When I GET "/api/review/games?language=es"
    Then the response status should be 200
    And the response should be a list of 0 items

  Scenario Outline: What is not the reviewer's is refused
    Given a reviewer "<role>" of "en" is signed in
    When I GET "<url>"
    Then the response status should be <status>

    Examples:
      | role           | url                                       | status |
      | asset-reviewer | /api/review/assets?language=fr&type=word  | 403    |
      | asset-reviewer | /api/review/games?language=en             | 403    |
      | asset-reviewer | /api/review/assets?language=en&type=sound | 400    |
      | game-reviewer  | /api/review/games?language=fr             | 403    |
      | game-reviewer  | /api/review/assets?language=en&type=word  | 403    |

  Scenario: Staff have the full pages, not these
    Given I am signed in as an admin
    When I GET "/api/review/languages"
    Then the response status should be 403
