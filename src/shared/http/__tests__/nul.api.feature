Feature: Text holding NUL is refused on every REST route (Git Issue #149)
  Postgres text cannot hold U+0000. Every mount except MCP and OAuth refuses it in the URL path, the query and the JSON
  body with 400 VALIDATION_ERROR, after its access guards and before its routes, so it never reaches the database. The
  message names the part; the details name the place as the route's own validation would. Under `npm run test:db`
  these scenarios run on Postgres, where a NUL used to answer 500.

  Scenario: A NUL in a body field is refused, naming the field, and nothing is created
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "zz-nul", "displayName": "Nul test", "displayNameNative": "a\u0000b" }
      """
    Then the response status should be 400
    And the response should be exactly:
      """
      { "error": { "code": "VALIDATION_ERROR", "message": "The request body cannot contain the NUL character (U+0000)", "details": [{ "path": ["displayNameNative"], "message": "Must not contain the NUL character (U+0000)" }] } }
      """
    When I GET "/api/languages/zz-nul"
    Then the response status should be 404

  Scenario: A NUL in a query value is refused, naming the parameter
    Given I am signed in as an editor
    When I GET "/api/phonemes?language=%00"
    Then the response status should be 400
    And the response should be exactly:
      """
      { "error": { "code": "VALIDATION_ERROR", "message": "The query string cannot contain the NUL character (U+0000)", "details": [{ "path": ["language"], "message": "Must not contain the NUL character (U+0000)" }] } }
      """

  Scenario: A NUL in the URL path is refused
    Given I am signed in as an editor
    When I GET "/api/library/snapshots/%00"
    Then the response status should be 400
    And the response should be exactly:
      """
      { "error": { "code": "VALIDATION_ERROR", "message": "The URL path cannot contain the NUL character (U+0000)", "details": [{ "path": [], "message": "Must not contain the NUL character (U+0000)" }] } }
      """

  Scenario: A NUL in a body that a mount's own parser reads is refused too
    The check runs after the mount's JSON parser: under /api/apps (5 MB bodies, parsed after the guard), a check placed
    before it would see no body.
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Nul\u0000app", "url": "https://games.example.org/" }
      """
    Then the response status should be 400
    And the response should be exactly:
      """
      { "error": { "code": "VALIDATION_ERROR", "message": "The request body cannot contain the NUL character (U+0000)", "details": [{ "path": ["name"], "message": "Must not contain the NUL character (U+0000)" }] } }
      """

  Scenario: A NUL in an upload's text field is refused, naming the field, before the upload is looked at
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with the field "langCode" holding a NUL and:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 400
    And the response should be exactly:
      """
      { "error": { "code": "VALIDATION_ERROR", "message": "The request body cannot contain the NUL character (U+0000)", "details": [{ "path": ["langCode"], "message": "Must not contain the NUL character (U+0000)" }] } }
      """

  Scenario: The access guard answers before the check
    Given I am not signed in
    When I POST "/api/languages" with:
      """
      { "code": "zz-nul", "displayName": "Nul test", "displayNameNative": "a\u0000b" }
      """
    Then the response status should be 401
