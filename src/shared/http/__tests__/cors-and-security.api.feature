Feature: CORS and security headers
  Browsers on allowlisted origins can call the API with credentials; everyone else is refused

  Scenario: An allowlisted origin receives CORS headers
    Given I am signed in as an editor
    When I GET "/api/engines" from origin "https://cms.example.org"
    Then the response status should be 200
    And the response header "Access-Control-Allow-Origin" should be "https://cms.example.org"
    And the response header "Access-Control-Allow-Credentials" should be "true"
    And the response header "Vary" should be "Origin"

  Scenario: Other origins receive no CORS headers
    Given I am signed in as an editor
    When I GET "/api/engines" from origin "https://evil.example.com"
    Then the response header "Access-Control-Allow-Origin" should be absent

  Scenario: Malformed origins are refused
    When I GET "/health" from origin "not a url"
    Then the response header "Access-Control-Allow-Origin" should be absent

  Scenario: Preflight from an allowlisted origin
    When I send a preflight request for PATCH "/api/languages/en" from origin "https://cms.example.org"
    Then the response status should be 204
    And the response header "Access-Control-Allow-Methods" should be "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    And the response header "Access-Control-Allow-Headers" should be "Authorization, Content-Type, Idempotency-Key, X-Request-Id, X-Mock-User"

  Scenario: Preflight from another origin
    When I send a preflight request for DELETE "/api/languages/en" from origin "https://evil.example.com"
    Then the response status should be 204
    And the response header "Access-Control-Allow-Origin" should be absent

  Scenario: Security headers are always sent
    When I GET "/health"
    Then the response header "X-Content-Type-Options" should be "nosniff"
    And the response header "X-Frame-Options" should be "DENY"
    And the response header "X-Powered-By" should be absent

  Scenario: Responses expose the headers the contract defines
    Given I am signed in as an editor
    When I GET "/api/engines" from origin "https://cms.example.org"
    Then the response header "Access-Control-Expose-Headers" should be "Location, Retry-After, X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset"

  Scenario: Outside tests the test identity header is not allowed
    Given the server does not honour the test identity header
    When I send a preflight request for PATCH "/api/languages/en" from origin "https://cms.example.org"
    Then the response header "Access-Control-Allow-Headers" should be "Authorization, Content-Type, Idempotency-Key, X-Request-Id"

  Scenario: Text files are checked out with LF
    Then the repository file ".gitattributes" should contain the line "* text=auto eol=lf"
    And the repository file ".gitattributes" should contain the line "*.png binary"
    And the repository file ".gitattributes" should contain the line "*.zip binary"
