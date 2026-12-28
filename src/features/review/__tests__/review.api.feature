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

  Scenario: A game reviewer reads the games switched on in their language
    Given a reviewer "game-reviewer" of "en" is signed in
    When I GET "/api/review/games?language=en"
    Then the response status should be 200
    And the response field "0.appKey" should equal "ftm"
    And the response field "0.title" should equal "Feed The Monster (English)"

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
