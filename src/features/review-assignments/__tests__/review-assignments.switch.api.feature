Feature: Review assignments exist only where the review flow is switched on (Git Issue #62, R-65)
  `REVIEWERS_ENABLED` is off by default. `review-assignments.api.feature` runs with it on.

  Scenario Outline: While it is off, none of the routes is there for <who>: <method> <path>
    Given reviewer accounts are switched off
    And I am signed in as <who>
    When I send <method> "/api/review-assignments<path>" with the body {}
    Then the response status should be 404
    And the response should match:
      """
      { "error": { "code": "NOT_FOUND", "message": "Route <method> /api/review-assignments<path> not found" } }
      """

    Examples:
      | who           | method | path                                                                                     |
      | an admin      | GET    | /                                                                                        |
      | an admin      | POST   | /                                                                                        |
      | an admin      | GET    | /reviewers                                                                               |
      | an admin      | GET    | /b1000000-0000-4000-8000-0000000000ff                                                    |
      | an admin      | PATCH  | /b1000000-0000-4000-8000-0000000000ff                                                    |
      | an admin      | GET    | /b1000000-0000-4000-8000-0000000000ff/items/10000000-0000-4000-8000-000000000001         |
      | an admin      | PUT    | /b1000000-0000-4000-8000-0000000000ff/checks/b1000000-0000-4000-8000-0000000000fe/answer |
      | an editor     | GET    | /                                                                                        |
      | an editor     | POST   | /                                                                                        |
      | an editor     | PUT    | /b1000000-0000-4000-8000-0000000000ff/checks/b1000000-0000-4000-8000-0000000000fe/answer |
      | a contributor | GET    | /                                                                                        |
      | a contributor | GET    | /b1000000-0000-4000-8000-0000000000ff                                                    |

  Scenario Outline: While it is off, none of the routes is there for a token: <method> <path>
    Given reviewer accounts are switched off
    And I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I send <method> "/api/review-assignments<path>" with the body {}
    Then the response status should be 404
    And the response should match:
      """
      { "error": { "code": "NOT_FOUND", "message": "Route <method> /api/review-assignments<path> not found" } }
      """

    Examples:
      | method | path                                  |
      | GET    | /                                     |
      | POST   | /                                     |
      | GET    | /b1000000-0000-4000-8000-0000000000ff |

  Scenario: While it is off, nobody is asked to sign in for it
    Given reviewer accounts are switched off
    And I am not signed in
    When I GET "/api/review-assignments"
    Then the response status should be 404
    And the response should match:
      """
      { "error": { "code": "NOT_FOUND", "message": "Route GET /api/review-assignments not found" } }
      """

  Scenario: While it is off, an asset's review state is still set and read
    Given reviewer accounts are switched off
    And I am signed in as an editor
    When I send POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with the body {"state":"nativeReviewed"}
    Then the response status should be 201
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "items.0.state" should equal "nativeReviewed"

  Scenario: Who-am-I says whether the caller may use it
    Given I am signed in as a contributor
    When I GET "/api/me"
    Then the response field "user.permissions.canUseReviewAssignments" should equal true
    Given reviewer accounts are switched off
    And I am signed in as an admin
    When I GET "/api/me"
    Then the response field "user.permissions.canUseReviewAssignments" should equal false
