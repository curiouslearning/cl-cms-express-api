Feature: Access levels of mounted resources
  Every resource is mounted as public, signed-in (session or bearer token) or session only.

  Scenario: A path under /api that no resource owns is 404 even when signed out
    Given I am not signed in
    When I GET "/api/does-not-exist"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: Protected resources answer 401 to anonymous callers
    Given I am not signed in
    When I GET "/api/engines"
    Then the response status should be 401
    And the error code should be "UNAUTHENTICATED"

  Scenario: An unknown sub-path of a protected resource answers 401 to anonymous callers
    Given I am not signed in
    When I GET "/api/engines/ftm/nothing-here"
    Then the response status should be 401

  Scenario: Session-only resources accept a signed-in session
    Given I am signed in as an admin
    When I GET "/api/users"
    Then the response status should be 200

  Scenario: Public resources need no credential
    Given I am not signed in
    When I GET "/health"
    Then the response status should be 200
