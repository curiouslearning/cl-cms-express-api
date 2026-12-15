Feature: Firebase sign-in over HTTP
  Under AUTH_PROVIDER=firebase the SPA signs in with Google through the Firebase JS SDK and posts the ID token; the
  API verifies it, checks the allowlist and starts its own session (spec 012). Google's keys are local stand-ins.

  Background:
    Given the server uses Firebase auth

  Scenario: Anyone can read the Firebase web config the SPA needs
    Given I am not signed in
    When I GET "/api/me"
    Then the response status should be 200
    And the response should match:
      """
      { "authenticated": false, "provider": "firebase", "user": null,
        "firebase": { "apiKey": "test-web-api-key", "authDomain": "cl-cms-test-project.firebaseapp.com",
                      "projectId": "cl-cms-test-project", "tenantId": null } }
      """

  Scenario: The tenant is published when one is configured
    Given the server uses Firebase auth with the tenant "cms-abc12"
    When I GET "/api/me"
    Then the response field "firebase.tenantId" should equal "cms-abc12"

  Scenario: An allowlisted Google user signs in and gets the CMS session cookie
    When I sign in with a Firebase token for "Editor@CuriousLearning.org"
    Then the response status should be 201
    And the response header "Location" should be "/api/me"
    And the session cookie should be set as httpOnly, SameSite=Lax and path-wide
    And the response should match:
      """
      { "authenticated": true, "provider": "firebase",
        "user": { "email": "editor@curiouslearning.org", "name": "Amy Example", "picture": "https://example.org/amy.png",
                  "role": "user", "permissions": { "canUpload": true, "canEdit": true, "canManageUsers": false } },
        "firebase": { "projectId": "cl-cms-test-project", "tenantId": null } }
      """
    And the response body should not contain the session id

  Scenario: The session cookie authenticates later requests and keeps the name and picture
    When I sign in with a Firebase token for "admin@curiouslearning.org"
    And I GET "/api/me"
    Then the response should match:
      """
      { "authenticated": true, "user": { "email": "admin@curiouslearning.org", "name": "Amy Example",
                                         "picture": "https://example.org/amy.png", "role": "admin" } }
      """
    When I GET "/api/engines"
    Then the response status should be 200

  Scenario: Signing in again replaces the previous session
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    And I sign in with a Firebase token for "admin@curiouslearning.org"
    And I GET "/api/engines" with the previous session cookie
    Then the response status should be 401

  Scenario: Signing out ends a Firebase session
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    And I DELETE "/api/session"
    Then the response status should be 204
    And the session cookie should be cleared
    When I GET "/api/engines" with the previous session cookie
    Then the response status should be 401

  Scenario: Removing the user from the allowlist ends their access
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    And "editor@curiouslearning.org" is removed from the allowlist
    And I GET "/api/engines"
    Then the response status should be 401

  Scenario: A role change applies to the next request
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    And "editor@curiouslearning.org" now has the role "contributor"
    And I GET "/api/me"
    Then the response field "user.role" should equal "contributor"

  Scenario: A valid Google identity that is not on the allowlist is forbidden
    When I sign in with a Firebase token for "stranger@gmail.com"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And no session cookie should be set

  Scenario Outline: A rejected token is unauthenticated and sets no cookie
    When I sign in with a Firebase token for "editor@curiouslearning.org" with <change>
    Then the response status should be 401
    And the error code should be "UNAUTHENTICATED"
    And no session cookie should be set

    Examples:
      | change                          |
      | an expiry 61 seconds ago        |
      | the audience of another project |
      | the issuer of another project   |
      | an unverified email             |
      | the sign-in provider "password" |
      | the tenant "cms-abc12"          |
      | a foreign signature             |
      | an unknown key id               |

  Scenario Outline: A token of another tenant is unauthenticated
    Given the server uses Firebase auth with the tenant "cms-abc12"
    When I sign in with a Firebase token for "editor@curiouslearning.org" with <change>
    Then the response status should be <status>

    Examples:
      | change                    | status |
      | the tenant "cms-abc12"    | 201    |
      | the tenant "other-x1y2z"  | 401    |
      | no tenant                 | 401    |

  Scenario Outline: A body that is not exactly one ID token is a validation error
    When I sign in with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And no session cookie should be set

    Examples:
      | body                                                |
      | {}                                                  |
      | { "idToken": "" }                                   |
      | { "idToken": 42 }                                   |
      | { "idToken": "a.b.c", "email": "admin@curiouslearning.org" } |
      | { "email": "admin@curiouslearning.org" }            |
      | { "role": "admin" }                                 |
      | { "idToken": "{{pad 17 kB}}" }                      |

  Scenario: Google's keys being unreachable is a temporary failure, not a bad token
    Given Google's signing keys cannot be fetched
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    Then the response status should be 503
    And the error code should be "SERVICE_UNAVAILABLE"
    And no session cookie should be set

  Scenario: Firebase sign-in shares the strict sign-in rate limit
    Given the server uses Firebase auth with 2 sign-ins per minute
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    And I sign in with a Firebase token for "editor@curiouslearning.org"
    And I sign in with a Firebase token for "editor@curiouslearning.org"
    Then the response status should be 429

  Scenario: The ID token never reaches the logs
    When I sign in with a Firebase token for "stranger@gmail.com"
    Then no log line should contain the ID token

  Scenario: Under mock authentication an ID token body is a validation error and no Firebase config is sent
    Given the server uses mock authentication
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    Then the response status should be 400
    When I GET "/api/me"
    Then the response field "provider" should equal "mock"
    And the response should not have the field "firebase"

  Scenario Outline: The firebase object always has exactly its four keys (cl-cms-app 010)
    Given <state>
    When I GET "/api/me"
    Then the response field "firebase" should equal {"apiKey":"test-web-api-key","authDomain":"cl-cms-test-project.firebaseapp.com","projectId":"cl-cms-test-project","tenantId":null}

    Examples:
      | state                                                       |
      | I am not signed in                                          |
      | I have signed in with a Firebase token for "editor@curiouslearning.org" |

  Scenario: The sign-in answer carries the same firebase object
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    Then the response status should be 201
    And the response field "firebase" should equal {"apiKey":"test-web-api-key","authDomain":"cl-cms-test-project.firebaseapp.com","projectId":"cl-cms-test-project","tenantId":null}

  Scenario: The SPA on its own origin signs in with credentials across origins
    When I send a preflight request for POST "/api/session" from origin "https://cms.example.org"
    Then the response status should be 204
    And the response header "Access-Control-Allow-Origin" should be "https://cms.example.org"
    And the response header "Access-Control-Allow-Credentials" should be "true"
    And the response header "Access-Control-Allow-Headers" should contain "Content-Type"
    When I sign in with a Firebase token for "editor@curiouslearning.org" from origin "https://cms.example.org"
    Then the response status should be 201
    And the response header "Access-Control-Allow-Origin" should be "https://cms.example.org"
    And the response header "Access-Control-Allow-Credentials" should be "true"
    And the session cookie should be set as httpOnly, SameSite=Lax and path-wide

  Scenario: A rate-limited sign-in answers with the error envelope
    Given the server uses Firebase auth with 1 sign-ins per minute
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    And I sign in with a Firebase token for "editor@curiouslearning.org"
    Then the response status should be 429
    And the error code should be "TOO_MANY_REQUESTS"
    And the error message should mention "Retry later"

  Scenario: In production the session cookie is Secure, even when the request arrived over plain HTTP (QA 012)
    Given the server uses Firebase auth with production cookies
    When I sign in with a Firebase token for "editor@curiouslearning.org"
    Then the response status should be 201
    And the session cookie should be Secure

  Scenario: A rejected token never reaches the logs (QA 012)
    When I sign in with a Firebase token for "editor@curiouslearning.org" with an expiry 61 seconds ago
    Then the response status should be 401
    And no log line should contain the ID token

  Scenario: A malformed sign-in body never puts its token in the logs (QA 012)
    When I sign in with a Firebase token for "editor@curiouslearning.org" and an extra field
    Then the response status should be 400
    And no log line should contain the ID token
