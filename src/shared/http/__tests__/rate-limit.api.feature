Feature: Rate limiting
  Per-IP fixed one-minute windows: a general limit for /api and a strict one for sign-in and token creation.

  Background:
    Given the rate limits are 3 requests and 2 sign-ins per minute

  Scenario: Sign-in attempts over the auth limit are refused with 429
    When I sign in with:
      """
      { "role": "user" }
      """
    And I sign in with:
      """
      { "role": "user" }
      """
    And I sign in with:
      """
      { "role": "user" }
      """
    Then the response status should be 429
    And the error code should be "TOO_MANY_REQUESTS"
    And the response header "Retry-After" should match "^[0-9]+$"

  Scenario: Token creation shares the auth limit
    Given I am signed in as an editor
    When I POST "/api/mcp-tokens" with:
      """
      { "name": "one", "permission": "upload" }
      """
    And I POST "/api/mcp-tokens" with:
      """
      { "name": "two", "permission": "upload" }
      """
    And I POST "/api/mcp-tokens" with:
      """
      { "name": "three", "permission": "upload" }
      """
    Then the response status should be 429

  Scenario: Responses within the limit carry the rate-limit headers
    Given I am signed in as an editor
    When I GET "/api/engines"
    Then the response status should be 200
    And the response header "RateLimit-Limit" should be "3"
    And the response header "RateLimit-Remaining" should be "2"
    And the response header "RateLimit-Reset" should match "^[0-9]+$"

  Scenario: A new window lets the client in again
    Given I am signed in as an editor
    When I GET "/api/engines" 4 times
    Then the response status should be 429
    When a minute passes
    And I GET "/api/engines"
    Then the response status should be 200

  Scenario: Health checks and previews are never limited
    Given I am signed in as an editor
    And I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET the preview entry without credentials 5 times
    Then the response status should be 200
    When I GET "/health/live" 5 times
    Then the response status should be 200

  Scenario: A draft preview's gameplay document has its own limit, whatever its spelling (Git Issue #57)
    Given I am signed in as an editor
    And I created a preview of content item "c0000000-0000-4000-8000-000000000003"
    When I GET the preview file "cms-draft/content.json" without credentials
    Then the response status should be 404
    And the response header "RateLimit-Limit" should be "3"
    When I GET the preview file "cms-draft%2Fcontent.json" without credentials
    And I GET the preview file "cms-draft%5Ccontent.json" without credentials
    Then the response status should be 404
    When I GET the preview file "cms-draft/content.json" without credentials
    Then the response status should be 429
    And the error code should be "TOO_MANY_REQUESTS"
    And the response header "Retry-After" should match "^[0-9]+$"
    When I GET the preview entry without credentials
    Then the response status should be 200
    When a minute passes
    And I GET the preview file "cms-draft/content.json" without credentials
    Then the response status should be 404

  Scenario: Rate limiting can be switched off
    Given rate limiting is disabled
    And I am signed in as an editor
    When I GET "/api/engines" 5 times
    Then the response status should be 200
    And the response header "RateLimit-Limit" should be absent
