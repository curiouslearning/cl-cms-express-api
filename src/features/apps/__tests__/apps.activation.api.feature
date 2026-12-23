Feature: Activating a schema version (spec 017, contract §8.1a, SC-011, SC-012)
  An admin activates a saved schema version; it is refused until every content has a content version for it. The
  public URL of every content switches with the active version, and switching back restores exactly what was served.

  The seed's FTM app (40000000-0000-4000-8000-000000000001) has revision 1 (2.1.0), active, and the English starter
  (50000000-0000-4000-8000-000000000001) with a content version for revision 1. Each scenario saves revision 2 (3.0.0,
  "the 3.0.0 change": StoneText a grapheme reference, PromptAudio a sound reference).

  Background:
    Given I am signed in as an admin
    When I POST the FTM definition with the 3.0.0 change at "3.0.0" on base 1 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 201

  Scenario: A content without a version for the target blocks the activation; nothing changes
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    And I remember the response body as "starter v1"
    And I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/activate"
    Then the response status should be 409
    And the error code should be "ACTIVATION_BLOCKED"
    And the response field "error.details" should equal { "revision": 2, "blocking": [ { "contentId": "50000000-0000-4000-8000-000000000001", "name": "English – starter levels", "langCode": "en", "reason": "missing-version" } ] }
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/readiness"
    Then the response status should be 200
    And the response should be exactly:
      """
      { "revision": 2, "active": false, "ready": false, "blocking": [ { "contentId": "50000000-0000-4000-8000-000000000001", "name": "English – starter levels", "langCode": "en", "reason": "missing-version" } ] }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema"
    Then the response field "revision" should equal 1
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response body should be exactly the remembered "starter v1"
    And the response header "X-Content-Schema-Version" should be "2.1.0"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/activations"
    Then the response should be a list of 1 item

  Scenario: Once every content has a version for it, the version activates and every public document switches; switching back restores them
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    And I remember the response body as "starter v1"
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture converted to the 3.0.0 change for schema revision 2
    Then the response status should be 200
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions"
    And I remember the response body as "versions"
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/readiness"
    Then the response should be exactly:
      """
      { "revision": 2, "active": false, "ready": true, "blocking": [] }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2"
    And I remember the response field "compiled" as the JSON "compiled 2"
    And I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/activate"
    Then the response status should be 200
    And the response should match:
      """
      { "revision": 2, "schemaVersion": "3.0.0", "active": true, "latest": true, "contentCount": 1, "missingContentCount": 0 }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema"
    Then the response field "revision" should equal 2
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "schemaRevision": 2, "latestSchemaRevision": 2, "schemaVersion": "3.0.0", "schemaStatus": "current" }
      """
    And the response field "schema" should be exactly the remembered JSON "compiled 2"
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" from origin "http://localhost:5720"
    Then the response status should be 200
    And the response header "X-Content-Schema-Version" should be "3.0.0"
    And the response field "Levels.0.Puzzles.0.targetstones.0.StoneText.text" should equal "a"
    And the response field "Levels.0.Puzzles.0.prompt.PromptAudio.grapheme.text" should equal "a"
    And the response should validate against the public schema of revision 2 of the app "40000000-0000-4000-8000-000000000001"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/activations"
    Then the response list should have "revision" values "2, 1"
    And the response list should have "previousRevision" values "1, null"
    And the response list should have "activatedBy" values "admin@curiouslearning.org, system"
    And the response field "0.schemaVersion" should equal "3.0.0"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/activate"
    Then the response status should be 200
    And the response field "active" should equal true
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/activations"
    Then the response should be a list of 2 items
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/1/activate"
    Then the response status should be 200
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response body should be exactly the remembered "starter v1"
    And the response header "X-Content-Schema-Version" should be "2.1.0"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response field "schema" should be exactly the compiled schema of the FTM definition fixture
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions"
    Then the response body should be exactly the remembered "versions"

  Scenario: Saving another version changes no public document (SC-012)
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    And I remember the response body as "starter v1"
    And I POST the FTM definition with an optional field "studio" at "2.2.0" on base 2 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 409
    When I POST the FTM definition with the 3.0.0 change at "3.1.0" on base 2 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 201
    And the response field "active" should equal false
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response body should be exactly the remembered "starter v1"
    And the response header "X-Content-Schema-Version" should be "2.1.0"

  Scenario: A content written for an inactive revision while another is active is not served, and blocks re-activating it
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture converted to the 3.0.0 change for schema revision 2
    And I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/activate"
    Then the response status should be 200
    When I POST the English starter fixture as "Old shape" in "fr" for schema revision 1 to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 201
    And I remember the response field "id" as "old"
    When I GET "/api/public/contents/{{old}}" without credentials
    Then the response status should be 409
    And the error code should be "CONTENT_VERSION_MISSING"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/1/activate"
    Then the response status should be 200
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/activate"
    Then the response status should be 409
    And the error code should be "ACTIVATION_BLOCKED"
    And the response field "error.details.blocking" should be a list whose "name" values are "Old shape"

  Scenario Outline: Only admins activate; anyone signed in reads readiness and activations
    Given I am signed in as <role>
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/1/activate"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/readiness"
    Then the response status should be 200
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/activations"
    Then the response status should be 200

    Examples:
      | role          |
      | an editor     |
      | a contributor |

  Scenario: Unknown and malformed revisions and apps
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/9/activate"
    Then the response status should be 404
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/0/activate"
    Then the response status should be 400
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/x/activate"
    Then the response status should be 400
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/9/readiness"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-0000000000ff/schema/activations"
    Then the response status should be 404
    When I POST "/api/apps/40000000-0000-4000-8000-0000000000ff/schema/versions/1/activate"
    Then the response status should be 404
    Given I am not signed in
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/1/activate"
    Then the response status should be 401

  Scenario Outline: A bearer token may not <what>, which changes what the apps are served: session only (Git Issue #83)
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "<path>"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"

    Examples:
      | what                       | path                                                                      |
      | activate a schema version  | /api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/activate |
      | reload the schema          | /api/apps/40000000-0000-4000-8000-000000000001/schema/reload              |
