Feature: Playing a language's game with the library as it is now (Git Issue #57)
  POST /api/languages/:code/apps/:appKey/previews layers the packs of the language's app list and starts the game with
  its gameplay document, whose references are resolved against the library at each read. The public address keeps
  serving the last saved snapshot, and nothing is published.

  Background:
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      {
        "name": "Letters for FTM", "url": "https://refs.example.org/", "engineSlug": "ftm",
        "definition": {
          "format": "cms-definition/1", "schemaVersion": "3.0.0",
          "root": { "type": "object", "fields": [
            { "key": "letter", "node": { "type": "reference", "to": ["grapheme"] } }
          ] }
        }
      }
      """
    Then the response status should be 201
    And I remember the response field "id" as "app"
    When I POST "/api/apps/{{app}}/contents" with:
      """
      { "name": "Levels", "langCode": "en", "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" } } }
      """
    Then the response status should be 201
    And I remember the response field "id" as "content"

  Scenario: A changed letter plays in the preview, and nothing reaches the apps
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003" with:
      """
      { "text": "ch" }
      """
    Then the response status should be 200
    Given I am signed in as a contributor
    When I POST "/api/languages/en/apps/ftm/previews"
    Then the response status should be 201
    And the response header "Location" should match "^/api/previews/[A-Za-z0-9_-]{43}/$"
    And the response should match:
      """
      { "langCode": "en", "content": { "name": "Levels" }, "contents": [ { "name": "Levels" } ] }
      """
    And the response field "entryUrl" should match "^/api/previews/[A-Za-z0-9_-]{43}/\?cr_lang=en&content=%2Fapi%2Fpreviews%2F[A-Za-z0-9_-]{43}%2Fcms-draft%2Fcontent.json$"
    And I keep the created preview
    When I GET the preview file "cms-draft/content.json" without credentials
    Then the response status should be 200
    And the response field "letter.text" should equal "ch"
    And the response header "X-Content-Schema-Version" should be "3.0.0"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-store"
    And the response header "Content-Security-Policy" should match "^sandbox allow-scripts[^;]*;"
    When I GET the preview entry without credentials
    Then the response status should be 200
    And the response body should contain "ftm engine v"
    And the response body should contain "['localStorage','sessionStorage']"
    When I GET "/api/public/contents/{{content}}" without credentials
    Then the response field "letter.text" should equal "c"
    And the content store should hold nothing under "static/v2/"
    And the CDN purger should not have been asked to clear anything
    When I GET "/api/revisions"
    Then the response field "total" should equal 0
    When I GET "/api/apps/{{app}}/contents/{{content}}/versions"
    Then the response should be a list of 1 item

  Scenario: The audit log records the start of a preview, never its token
    When I POST "/api/languages/en/apps/ftm/previews"
    Then the response status should be 201
    And I keep the created preview
    And the audit log should hold one change "POST /api/languages/{code}/apps/{appKey}/previews" whose records include "en", "ftm"
    And no stored audit entry should contain the preview's token

  Scenario: Nor does it hold the token of an uploaded pack's preview
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    Then the audit log should hold one change "POST /api/content-items/{id}/previews" whose records include "c0000000-0000-4000-8000-000000000003"
    And no stored audit entry should contain the preview's token

  Scenario: The preview of an uploaded pack is as before: no document, no stand-in
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET the preview file "cms-draft/content.json" without credentials
    Then the response status should be 404
    When I GET the preview entry without credentials
    Then the response body should not contain "['localStorage','sessionStorage']"

  Scenario: A bearer token cannot create one
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/languages/en/apps/ftm/previews"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario Outline: What cannot be played answers why
    When I POST "/api/languages/<code>/apps/<app>/previews" with:
      """
      <body>
      """
    Then the response status should be <status>

    Examples:
      | code | app  | body                                                     | status |
      | en   | ftm  | { "contentId": "50000000-0000-4000-8000-0000000000ff" }  | 404    |
      | xx   | ftm  | {}                                                       | 404    |
      | es   | ftm  | {}                                                       | 409    |
      | en   | ftm  | { "level": 3 }                                           | 400    |
      | en   | FTM! | {}                                                       | 400    |
