Feature: Signed-in changes come from the CMS's own site (spec 068, Git Issue #68)
  A POST, PUT, PATCH or DELETE under a signed-in or session mount, made with the session (the test identity header
  counts as one), is refused with 403 when its Origin header names an origin the CMS does not trust. Trusted: the
  request's own scheme and host (the scheme honours trust proxy), the public API base, the CORS allowlist
  (https://cms.example.org in tests) and, outside production, localhost (off in tests). Without an Origin, a
  Sec-Fetch-Site other than same-origin or none is refused; a change with neither header is not checked. Reads and bearer
  tokens are not checked.

  Scenario Outline: A change from an untrusted origin is refused and changes nothing
    Given I am signed in as an editor
    When I POST "/api/languages" from origin "<origin>" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "must come from the CMS's own site"
    When I GET "/api/languages/pt"
    Then the response status should be 404

    Examples:
      | origin                  |
      | https://evil.example    |
      | null                    |
      | not a url               |
      | http://localhost:5173   |

  Scenario: Publishing from an untrusted origin is refused
    Given the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions" from origin "https://evil.example"
    Then the response status should be 403
    And the error message should mention "must come from the CMS's own site"
    When I GET "/api/revisions/live"
    Then the response field "live" should equal null

  Scenario: A session-only mount is checked too
    Given I am signed in as an admin
    When I POST "/api/users" from origin "https://evil.example" with:
      """
      { "email": "new.person@example.org", "role": "contributor" }
      """
    Then the response status should be 403
    And the error message should mention "must come from the CMS's own site"

  Scenario Outline: A change from a trusted origin, or with no Origin, is accepted
    Given I am signed in as an editor
    When I POST "/api/languages" from origin "<origin>" to host "<host>" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    Then the response status should be 201

    Examples:
      | origin                      | host                 |
      | https://cms.example.org     | api.internal:8080    |
      | http://Studio.Example.net   | studio.example.net   |
      | none                        | api.internal:8080    |

  Scenario: The own host is trusted only with the scheme the request arrived on
    Given the API trusts 1 proxy hop
    And I am signed in as an editor
    When I POST "/api/languages" from origin "http://studio.example.net" to host "studio.example.net" forwarded as https with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    Then the response status should be 403
    And the error message should mention "must come from the CMS's own site"
    When I POST "/api/languages" from origin "https://studio.example.net" to host "studio.example.net" forwarded as https with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    Then the response status should be 201

  Scenario Outline: Without an Origin, only a same-origin or user-initiated fetch is accepted
    Given I am signed in as an editor
    When I POST "/api/languages" with the header "Sec-Fetch-Site" set to "<site>" and the body:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    Then the response status should be <status>

    Examples:
      | site        | status |
      | cross-site  | 403    |
      | same-site   | 403    |
      | same-origin | 201    |
      | none        | 201    |
      | Same-Origin | 201    |
      | cross-sight | 403    |
      |             | 403    |

  Scenario: The public API base is trusted
    Given the public API base is "https://cms.curiouslearning.test"
    And I am signed in as an editor
    When I POST "/api/languages" from origin "https://cms.curiouslearning.test" to host "api.internal:8080" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    Then the response status should be 201

  Scenario: A bearer token is not checked
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/languages" from origin "https://evil.example" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    Then the response status should be 201

  Scenario: A read is not checked
    Given I am signed in as an editor
    When I GET "/api/languages" from origin "https://evil.example"
    Then the response status should be 200
