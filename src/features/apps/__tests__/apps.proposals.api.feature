Feature: An app's schema proposal over HTTP (Git Issue #119)
  An engine upload may leave a schema proposal for the app linked to its engine. Anyone signed in reads it, as an import
  result; only an admin dismisses it, after saving it as a version through the versions route. The seeded app is
  "Feed The Monster" (40000000-…-0001).

  Scenario: Anyone signed in reads an app's proposal from its engine
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "ftm" }
      """
    Then the response status should be 200
    Given the app "40000000-0000-4000-8000-000000000001" has a schema proposal at version "9.0.0" from upload "c0000000-0000-4000-8000-000000000099" of the engine "ftm" by "dev@curiouslearning.org"
    And I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal"
    Then the response status should be 200
    And the response should match:
      """
      { "appId": "40000000-0000-4000-8000-000000000001", "contentItemId": "c0000000-0000-4000-8000-000000000099",
        "engineSlug": "ftm", "uploadedBy": "dev@curiouslearning.org", "createdAt": "2026-12-21T09:00:00.000Z",
        "source": "import-upload", "sourceUrl": null, "ok": true, "errors": [], "definition": { "schemaVersion": "9.0.0" } }
      """

  Scenario: An app without a proposal, an unknown app and a malformed id
    Given I am signed in as an editor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-000000000999/schema/proposal"
    Then the response status should be 404
    When I GET "/api/apps/not-a-uuid/schema/proposal"
    Then the response status should be 400

  Scenario: Only an admin dismisses a proposal, once, naming the upload it came from
    Given the app "40000000-0000-4000-8000-000000000001" has a schema proposal at version "9.0.0" from upload "c0000000-0000-4000-8000-000000000099" of the engine "ftm" by "dev@curiouslearning.org"
    And I am signed in as an editor
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal?contentItemId=c0000000-0000-4000-8000-000000000099"
    Then the response status should be 403
    Given I am signed in as an admin
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal"
    Then the response status should be 400
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal?contentItemId=not-a-uuid"
    Then the response status should be 400
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal?contentItemId=c0000000-0000-4000-8000-000000000098"
    Then the response status should be 409
    And the error code should be "SCHEMA_PROPOSAL_REPLACED"
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal?contentItemId=c0000000-0000-4000-8000-000000000099"
    Then the response status should be 204
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal"
    Then the response status should be 404
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/schema/proposal?contentItemId=c0000000-0000-4000-8000-000000000099"
    Then the response status should be 404

  Scenario: Deleting an app deletes its proposal
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Orchard", "url": "https://orchard.example.org/" }
      """
    Then the response status should be 201
    Given the app at the returned location has a schema proposal at version "1.0.0" from upload "c0000000-0000-4000-8000-000000000098" of the engine "crwp" by "dev@curiouslearning.org"
    When I DELETE the returned location
    Then the response status should be 204
    And the schema proposal of that app should be gone
