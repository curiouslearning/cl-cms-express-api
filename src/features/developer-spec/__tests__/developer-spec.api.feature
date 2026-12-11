Feature: Anyone can read the game developer spec, without signing in (CLT-131, FR-008, FR-010, FR-012)
  The stakeholders want the spec public: a team can read it before it has any CMS access. The index lists the
  documents with their versions and public URLs; each document is its Markdown text. Responses revalidate (no-cache
  and an ETag), so a deploy with a new version shows at once.

  Scenario: The index lists the three documents with absolute URLs, without credentials
    Given the public API base is "https://cms-api.example.org"
    When I GET "/api/public/developer-spec" without credentials
    Then the response status should be 200
    And the response field "documents" should be a list whose "id" values are "game-developer-spec, asset-requirements, parent-app-contract"
    And the response field "documents.0.version" should equal "2.1"
    And the response field "documents.0.title" should equal "Curious Learning game developer specification"
    And the response field "documents.0.updated" should match "^\d{4}-\d{2}-\d{2}$"
    And the response field "documents.0.url" should equal "https://cms-api.example.org/api/public/developer-spec/game-developer-spec"
    And the response field "documents.1.url" should equal "https://cms-api.example.org/api/public/developer-spec/asset-requirements"
    And the response field "documents.1.bytes" should be the size of the file "docs/game-developer-spec/asset-requirements.md"
    And the response field "documents.2.url" should equal "https://cms-api.example.org/api/public/developer-spec/parent-app-contract"
    And the response header "Cache-Control" should be "no-cache"

  Scenario Outline: A document is its Markdown, readable in a browser, from any origin
    When I GET the file "/api/public/developer-spec/<id>" without credentials from origin "https://partner.example.com"
    Then the response status should be 200
    And the response header "Content-Type" should be "text/markdown; charset=utf-8"
    And the response header "Content-Disposition" should be "inline"
    And the response header "Cache-Control" should be "no-cache"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "ETag" should match "."
    And the response body should be the bytes of the file "docs/game-developer-spec/<id>.md"

    Examples:
      | id                  |
      | game-developer-spec |
      | asset-requirements  |
      | parent-app-contract |

  Scenario: An unchanged document revalidates with 304
    When I GET the file "/api/public/developer-spec/game-developer-spec" without credentials
    And I remember the response header "ETag" as "tag"
    And I GET the file "/api/public/developer-spec/game-developer-spec" without credentials with the header "If-None-Match" set to "{{tag}}"
    Then the response status should be 304

  Scenario: An unknown document is 404
    When I GET "/api/public/developer-spec/no-such-document" without credentials
    Then the response status should be 404
    And the response field "error.code" should equal "NOT_FOUND"

  # Requests never name a file: ids map to files through a fixed catalogue in code, read once at start-up.
  Scenario Outline: A malformed id is 400
    When I GET "/api/public/developer-spec/<id>" without credentials
    Then the response status should be 400
    And the response body should not contain "package.json"

    Examples:
      | id                 |
      | Game-Developer-Spec |
      | ..%2Fpackage.json  |
      | -spec              |
      | spec.md            |

  Scenario: The spec stays public when the MCP endpoint is turned off
    Given the API runs with the MCP endpoint turned off
    When I GET "/api/public/developer-spec" without credentials
    Then the response status should be 200
