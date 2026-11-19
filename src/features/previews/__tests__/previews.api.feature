Feature: Preview serving
  As an editor
  I want to play a language pack in the browser before promoting it
  Without the game's own code ever acting with my session

  Background:
    Given I am signed in as an editor

  Scenario: The entry page is served with its root-relative paths rewritten
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET the preview entry without credentials
    Then the response status should be 200
    And the response header "Content-Type" should be "text/html; charset=utf-8"
    And the response body should contain "src=\"./game.js\""
    And the response body should contain "href=\"./style.css\""
    And the response body should not contain "src=\"/game.js\""

  Scenario: Preview pages run in a sandbox without the session
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET the preview entry without credentials
    Then the response header "Content-Security-Policy" should match "^sandbox allow-scripts[^;]*;"
    And the response header "Content-Security-Policy" should not contain "allow-same-origin"
    And the response header "X-Frame-Options" should be "SAMEORIGIN"
    And the response header "Cache-Control" should be "no-store"
    And the response header "Set-Cookie" should be absent

  Scenario: Assets come from the package with their MIME type
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET the preview file "game.js" without credentials
    Then the response status should be 200
    And the response header "Content-Type" should be "application/javascript; charset=utf-8"
    And the response header "Access-Control-Allow-Origin" should be "*"
    When I GET the preview file "content/_/en/strings.json" without credentials
    Then the response status should be 200
    And the response body should contain "Hello from en v1"

  Scenario: A three-tier preview serves the book and the language files
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000009"
    When I GET the preview file "content/the-cat/book.json" without credentials
    Then the response status should be 200
    When I GET the preview file "content/the-cat/en/strings.json" without credentials
    Then the response status should be 200

  Scenario: Language files override the engine's
    When I upload to "/api/content-items" with:
      | field      | value     |
      | kind       | lang      |
      | engineSlug | ftm       |
      | langCode   | en        |
      | file       | @override |
      | icon       | @png      |
    And I created a preview of the uploaded item
    And I GET the preview entry without credentials
    Then the response status should be 200
    And the response body should contain "Overridden by the language pack"

  Scenario: A package without index.html cannot be previewed
    When I upload to "/api/content-items" with:
      | field       | value                                       |
      | kind        | engine                                      |
      | engineSlug  | letter-trace                                |
      | title       | Letter Trace                                |
      | urlTemplate | https://apps.example.org/lt/?cr_lang={lang} |
      | file        | @zip                                        |
    And I upload to "/api/content-items" with:
      | field      | value        |
      | kind       | lang         |
      | engineSlug | letter-trace |
      | langCode   | en           |
      | file       | @zip         |
      | icon       | @png         |
    And I created a preview of the uploaded item
    And I GET the preview entry without credentials
    Then the response status should be 409
    And the error message should mention "index.html"

  Scenario: The entry without its trailing slash redirects
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET the preview without its trailing slash
    Then the response status should be 302
    And the response header "Location" should match "^/api/previews/[A-Za-z0-9_-]{43}/$"

  Scenario Outline: Unknown tokens and files outside the package answer 404
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET "<path>" of the preview without credentials
    Then the response status should be 404

    Examples:
      | path                      |
      | missing.js                |
      | %2e%2e/%2e%2e/package.json |
      | ../../../package.json     |

  Scenario: An unknown preview token answers 404
    When I GET "/api/previews/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/" without credentials
    Then the response status should be 404

  Scenario Outline: Every seeded language pack can be previewed
    Given I created a preview of content item "<item>"
    When I GET the preview entry without credentials
    Then the response status should be 200
    And the response body should contain "<engine> engine v"
    When I GET the preview file "<strings>" without credentials
    Then the response status should be 200
    And the response body should contain "Hello from <lang> v<version>"

    Examples:
      | item                                 | engine | strings                          | lang | version |
      | c0000000-0000-4000-8000-000000000003 | ftm    | content/_/en/strings.json        | en   | 1       |
      | c0000000-0000-4000-8000-000000000004 | ftm    | content/_/es/strings.json        | es   | 1       |
      | c0000000-0000-4000-8000-000000000005 | ftm    | content/_/fr/strings.json        | fr   | 1       |
      | c0000000-0000-4000-8000-000000000006 | ftm    | content/_/fr/strings.json        | fr   | 2       |
      | c0000000-0000-4000-8000-000000000012 | ftm    | content/_/en/strings.json        | en   | 2       |
      | c0000000-0000-4000-8000-000000000009 | crwp   | content/the-cat/en/strings.json  | en   | 1       |
      | c0000000-0000-4000-8000-000000000011 | crwp   | content/my-family/sw/strings.json | sw  | 1       |
      | c0000000-0000-4000-8000-000000000013 | crwp   | content/my-family/sw/strings.json | sw  | 2       |

  Scenario: The entry page forwards the game's console to the CMS
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET the preview entry without credentials
    Then the response body should contain "type:'cr-preview-log'"
    And the response body should contain "parent.postMessage("
    And the response body should contain "unhandledrejection"
    And the console bridge should come before the game's own scripts
    And the response header "Content-Security-Policy" should not contain "allow-same-origin"

  Scenario: An asset of a preview whose stored ZIP is gone answers 409
    Given I created a preview of content item "c0000000-0000-4000-8000-000000000004"
    And the stored files of content item "c0000000-0000-4000-8000-000000000004" are deleted
    When I GET the preview file "game.js" without credentials
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario Outline: A malformed escape in the URL is a client error, not a server error
    Given I am not signed in
    When I GET "<url>" without credentials
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"
    And no error-level log line should be captured

    Examples:
      | url                                                        |
      | /api/previews/%E0%A4%A/                                    |
      | /api/previews/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/%E0%A4%A |
