Feature: Structured request logging
  Every request is one JSON log line with a request id; secrets never reach the logs.

  Scenario: Each request is logged once as JSON, without its query string
    Given I am signed in as an editor
    When I GET "/api/engines?secret=hunter2"
    Then exactly one request log line should be captured for "GET /api/engines" with status 200
    And that log line should have the user "editor@curiouslearning.org" over a "session"
    And that log line should have a numeric duration and a request id
    And no captured log line should contain "hunter2"

  Scenario: A valid incoming request id is reused and echoed
    Given I am signed in as an editor
    When I GET "/api/engines" with the request id "abc-123"
    Then the response header "X-Request-Id" should be "abc-123"
    And the request log line should have the request id "abc-123"

  Scenario: An invalid request id is replaced
    Given I am signed in as an editor
    When I GET "/api/engines" with the request id "not valid!"
    Then the response header "X-Request-Id" should match "^[0-9a-f-]{36}$"

  Scenario: No raw token appears in any log line
    Given I am signed in as an editor
    When I POST "/api/mcp-tokens" with:
      """
      { "name": "Logged", "permission": "upload" }
      """
    And I remember the response field "token" as a secret
    And I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    And I remember the response field "token" as a secret
    And I GET the preview entry without credentials
    And I use the remembered secret 1 as a bearer token
    And I GET "/api/content-items"
    Then the response status should be 200
    And no captured log line should contain a remembered secret

  Scenario: Unexpected errors are logged with the request id, and the client sees only the envelope
    Given I am signed in as an editor
    And the engines store fails with "database exploded"
    When I GET "/api/engines" with the request id "err-1"
    Then the response status should be 500
    And the error code should be "INTERNAL_ERROR"
    And the response body should not contain "database exploded"
    And an "error" log line should be captured with the request id "err-1" and the error "database exploded"

  Scenario: A warn log level hides successful requests but keeps server errors
    Given the log level is "warn"
    And I am signed in as an editor
    When I GET "/api/engines"
    Then no request log line should be captured
    Given the engines store fails with "boom"
    When I GET "/api/engines"
    Then exactly one request log line should be captured for "GET /api/engines" with status 500

  Scenario Outline: Preview tokens never reach the logs, whatever the request looks like
    Given I am signed in as an editor
    And I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    And I remember the response field "token" as a secret
    When I GET the preview entry <variant> without credentials
    Then no captured log line should contain a remembered secret

    Examples:
      | variant                      |
      | with an upper-case path      |
      | with a percent-encoded token |

  Scenario Outline: Odd-looking preview URLs never put their token in the logs
    Given I am not signed in
    When I GET "<url>" without credentials
    Then no captured log line should contain "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"

    Examples:
      | url                                                                  |
      | /api%2Fpreviews%2FAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde/%ZZ     |
      | /api%252Fpreviews%252FAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde     |
      | /api//previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde/           |

  Scenario Outline: A preview URL with a malformed escape logs no piece of its token
    Given I am signed in as an editor
    And I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    And I remember the response field "token" as a secret
    When I GET the preview path "<path>" without credentials
    Then the response status should be 400
    And a "warn" log line "malformed URL encoding" should have exactly the fields {"reason":"URIError"}
    And no captured log line should contain any 8-character piece of a remembered secret

    Examples:
      | path                          |
      | /api/previews/{token}%E0/     |
      | /api/previews/{token}%ZZ/     |
      | /api/previews/x/{token}%ZZ    |
      | /api/previews/{token}%E0      |

  Scenario Outline: Odd path shapes never put a piece of a preview token in the logs
    Given I am not signed in
    When I GET "<url>" without credentials
    Then no captured log line should contain any 8-character piece of "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"

    Examples:
      | url                                                                 |
      | /api%2Fpreviews%2FAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde%ZZ    |
      | /api%5Cpreviews%5CAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde       |
      | /api/./previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde         |
      | /api/x/../previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde      |
      | /api/previews/%20AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde        |
      | /api/previews/"AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde          |

  Scenario Outline: A preview token encoded many levels deep never reaches the logs
    Given I am not signed in
    When I GET "<template>" with "<inner>" encoded <levels> levels deep without credentials
    Then no captured log line should contain any 8-character piece of "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"

    Examples:
      | template                 | inner                                                    | levels |
      | /api%2Fpreviews%2F{x}%ZZ | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde              | 1      |
      | /api/previews/{x}/       | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde              | 6      |
      | /{x}                     | api/previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde | 7      |
      | /api/previews/{x}%ZZ     | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde              | 6      |
      | /api/previews/{x}        | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde              | 40     |

  Scenario Outline: A valid long request id is logged as sent
    Given I am signed in as an editor
    When I GET "/api/engines" with the request id "<id>"
    Then the response header "X-Request-Id" should be "<id>"
    And the request log line should have the request id "<id>"

    Examples:
      | id                                                |
      | 4bf92f3577b34da6a3ce929d0e0e4736                  |
      | 0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331 |
      | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789              |

  Scenario Outline: Long valid slugs and language codes stay readable in logged paths
    Given I am signed in as an editor
    When I GET "<path>"
    Then exactly one request log line should be captured for "GET <path>" with status <status>

    Examples:
      | path                                                              | status |
      | /api/engines/feed-the-monster-extended-edition-for-classroom-26   | 404    |
      | /api/languages/haitian-creole-with-a-very-long-regional-variant   | 404    |
      | /api/engines/feedthemonsterextendededitionforclassroom2026        | 404    |
