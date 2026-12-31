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

  Scenario Outline: Contributors are refused on editor-only operations
    Given I am signed in as a contributor
    When I send <method> "<path>" with the body <body>
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

    Examples:
      | method | path                                                             | body                         |
      | DELETE | /api/content-items/superseded                                    | none                         |
      | PATCH  | /api/content-items/c0000000-0000-4000-8000-000000000005          | {"versionNotes": "x"}        |
      | PATCH  | /api/languages/fr                                                | {"description": "x"}         |
      | DELETE | /api/languages/haitian-creole                                    | none                         |

  Scenario Outline: The old publishing model's routes answer 404 at once (Git Issue #45)
    Given I am signed in as an admin
    When I send <method> "<path>" with the body <body>
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

    Examples:
      | method | path                                                              | body                 |
      | GET    | /api/publishing                                                   | none                 |
      | GET    | /api/publishing/changes                                           | none                 |
      | POST   | /api/publishing/rebuild-requests                                  | none                 |
      | POST   | /api/publishing/publish-requests                                  | none                 |
      | GET    | /api/manifests                                                    | none                 |
      | POST   | /api/manifests                                                    | {"name": "Trial"}    |
      | POST   | /api/manifests/validation                                         | {"entries": []}      |
      | GET    | /api/manifests/a0000000-0000-4000-8000-000000000002               | none                 |
      | PATCH  | /api/manifests/a0000000-0000-4000-8000-000000000002               | {"description": "x"} |
      | DELETE | /api/manifests/a0000000-0000-4000-8000-000000000004               | none                 |
      | POST   | /api/content-items/c0000000-0000-4000-8000-000000000012/promotion | none                 |
      | POST   | /api/content-items/c0000000-0000-4000-8000-000000000008/demotion  | none                 |
