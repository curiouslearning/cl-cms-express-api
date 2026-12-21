Feature: Session API
  As a developer running the CMS against mock authentication
  I want to sign in and out over HTTP with a browser session
  So that the SPA can use the API end to end before Google sign-in exists

  Scenario: Nobody is signed in without a credential
    Given I am not signed in
    When I GET "/api/me"
    Then the response status should be 200
    And the response should match:
      """
      { "authenticated": false, "provider": "mock", "user": null }
      """

  Scenario: Signing in with an allowlisted email sets a session cookie
    When I sign in with:
      """
      { "email": "Editor@CuriousLearning.org" }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/me"
    And the session cookie should be set as httpOnly, SameSite=Lax and path-wide
    And the response should match:
      """
      { "authenticated": true, "provider": "mock",
        "user": { "email": "editor@curiouslearning.org", "name": null, "picture": null, "role": "user",
                  "permissions": { "canUpload": true, "canEdit": true, "canManageUsers": false } } }
      """
    And the response body should not contain the session id

  Scenario: The session cookie is named __session, the only cookie Firebase Hosting forwards (runbook F1)
    When I sign in with:
      """
      { "email": "editor@curiouslearning.org" }
      """
    Then the response header "Set-Cookie" should match "^__session=[A-Za-z0-9_-]{43,};"
    When I GET "/api/me" with the session cookie named "__session"
    Then the response field "authenticated" should equal true
    When I GET "/api/me" with the session cookie named "cl_cms_session"
    Then the response field "authenticated" should equal false

  Scenario: Signing in with a role picks the first allowlisted user holding it
    When I sign in with:
      """
      { "role": "contributor" }
      """
    Then the response status should be 201
    And the response field "user.email" should equal "contributor@curiouslearning.org"

  Scenario Outline: The signed-in user sees their own permissions
    Given I sign in with a session as <who>
    When I GET "/api/me"
    Then the response status should be 200
    And the response should match:
      """
      { "authenticated": true, "user": { "email": "<email>", "role": "<role>",
        "permissions": { "canUpload": true, "canEdit": <canEdit>, "canManageUsers": <canManageUsers> } } }
      """

    Examples:
      | who           | email                           | role        | canEdit | canManageUsers |
      | an admin      | admin@curiouslearning.org       | admin       | true    | true           |
      | an editor     | editor@curiouslearning.org      | user        | true    | false          |
      | a contributor | contributor@curiouslearning.org | contributor | false   | false          |

  Scenario: The session cookie alone authenticates protected requests
    Given I sign in with a session as an editor
    When I GET "/api/engines"
    Then the response status should be 200

  Scenario: Signing out ends the session
    Given I sign in with a session as an editor
    When I DELETE "/api/session"
    Then the response status should be 204
    And the session cookie should be cleared
    When I GET "/api/engines" with the previous session cookie
    Then the response status should be 401

  Scenario: Signing out without a session still answers 204
    Given I am not signed in
    When I DELETE "/api/session"
    Then the response status should be 204

  Scenario: Signing in again replaces the previous session
    Given I sign in with a session as an editor
    When I sign in with:
      """
      { "email": "admin@curiouslearning.org" }
      """
    And I GET "/api/engines" with the previous session cookie
    Then the response status should be 401

  Scenario: Emails that are not on the allowlist cannot sign in
    When I sign in with:
      """
      { "email": "stranger@example.org" }
      """
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And no session cookie should be set

  Scenario: A role nobody holds cannot sign in
    Given "contributor@curiouslearning.org" is removed from the allowlist
    When I sign in with:
      """
      { "role": "contributor" }
      """
    Then the response status should be 403

  Scenario: Both an email and a role is a validation error
    When I sign in with:
      """
      { "email": "admin@curiouslearning.org", "role": "admin" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Removing a signed-in user ends their access
    Given I sign in with a session as an editor
    And "editor@curiouslearning.org" is removed from the allowlist
    When I GET "/api/engines"
    Then the response status should be 401
    When I GET "/api/me"
    Then the response field "authenticated" should equal false

  Scenario: A role change applies to the next request
    Given I sign in with a session as an editor
    And "editor@curiouslearning.org" now has the role "contributor"
    When I GET "/api/me"
    Then the response field "user.role" should equal "contributor"

  Scenario: Mock sign-in is refused without mock authentication (spec 012: Firebase takes an ID token instead)
    Given the server does not use mock authentication
    When I sign in with:
      """
      { "email": "admin@curiouslearning.org" }
      """
    Then the response status should be 400
    And no session cookie should be set
    When I GET "/api/me"
    Then the response field "provider" should equal "firebase"

  Scenario: Outside the test environment the X-Mock-User header is ignored
    Given the server does not honour the test identity header
    And I am signed in as an admin
    When I GET "/api/engines"
    Then the response status should be 401
    When I GET "/api/me"
    Then the response field "authenticated" should equal false

  Scenario Outline: A tampered, unknown or malformed session cookie reads as anonymous
    Given I send the session cookie "<cookie>"
    When I GET "/api/me"
    Then the response status should be 200
    And the response field "authenticated" should equal false
    When I GET "/api/engines"
    Then the response status should be 401

    Examples:
      | cookie                                         |
      | forged-session-id                              |
      | theAvJBP_IbupR7eX_gBkYJ_aopCOFqjLt18T_rPRq4    |
      | %E0%A4%A                                       |
      | %00                                            |

  Scenario: A real session id with one character changed reads as anonymous
    Given I sign in with a session as an editor and one character of the cookie is changed
    When I GET "/api/me"
    Then the response field "authenticated" should equal false
    When I GET "/api/engines"
    Then the response status should be 401

  Scenario: A sign-in cookie lasts 14 days (spec 070)
    When I sign in with:
      """
      { "email": "editor@curiouslearning.org" }
      """
    Then the session cookie should last 14 days

  Scenario: A session last renewed over an hour ago is renewed by any request, with a fresh 14-day cookie (spec 070)
    Given I sign in with a session as an editor
    And my session was last renewed 2 hours ago
    When I GET "/api/me"
    Then the response field "authenticated" should equal true
    And the session cookie should last 14 days
    And my stored session should end 14 days from now

  Scenario: A session renewed within the last hour gets no new cookie (spec 070)
    Given I sign in with a session as an editor
    When I GET "/api/engines"
    Then the response status should be 200
    And no session cookie should be set

  Scenario: A public mount never renews the session, /api/me does (Git Issue #70 review)
    Given I sign in with a session as an editor
    And my session was last renewed 2 hours ago
    When I GET "/api/public/developer-spec"
    Then the response status should be 200
    And no session cookie should be set
    When I GET "/api/me"
    Then the response field "authenticated" should equal true
    And the session cookie should last 14 days

  Scenario: An ended session is anonymous and is deleted (spec 070)
    Given I sign in with a session as an editor
    And my session ended 1 minute ago
    When I GET "/api/me"
    Then the response field "authenticated" should equal false
    And no session cookie should be set
    And my stored session should be gone
    When I GET "/api/engines"
    Then the response status should be 401

  Scenario: A bearer request never renews a session cookie it also carries (spec 070)
    Given I sign in with a session as an editor
    And my session was last renewed 2 hours ago
    And I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I GET "/api/engines"
    Then the response status should be 200
    And no session cookie should be set
