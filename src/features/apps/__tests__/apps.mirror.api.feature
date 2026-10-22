Feature: The schema mirror the previous release reads (spec 017, FR-017, T022)
  `apps.schema` holds the active version's compiled authoring schema without the `x-cms-ref` annotations, so the
  previous release (whose strict Ajv knows only `x-schema-version` and `x-cms-source`) can compile it while a version
  with reference fields is active. Its `{ type, id }` reference objects are validated exactly as before. API
  responses serve the active version's full compiled schema.

  Background:
    Given I am signed in as an admin
    When I POST the FTM definition with the 3.0.0 change at "3.0.0" on base 1 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture converted to the 3.0.0 change for schema revision 2
    And I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/activate"
    Then the response status should be 200

  Scenario: The mirror has no x-cms-ref and judges every document as the compiled schema does; responses keep x-cms-ref
    Then the stored schema of the app "40000000-0000-4000-8000-000000000001" should hold no "x-cms-ref"
    And with the previous release's keywords the stored schema of the app "40000000-0000-4000-8000-000000000001", like the compiled schema of its revision 2, should judge:
      | document                                        | valid |
      | the 3.0.0 starter                               | yes   |
      | the 3.0.0 starter with StoneText "a"            | no    |
      | the 3.0.0 starter with a StoneText id "a"       | no    |
      | the 3.0.0 starter with a StoneText of type "word" | no  |
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response field "schema" should be exactly the compiled schema of revision 2 of the app "40000000-0000-4000-8000-000000000001"
    And the response field "schema.$defs.stone.properties.StoneText.x-cms-ref" should equal ["grapheme"]
    And the response field "schemaStatus" should equal "current"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/1/activate"
    Then the response field "active" should equal true
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response field "schema" should be exactly the compiled schema of the FTM definition fixture

  Scenario: The previous release writes a content and its schema while 3.0.0 is active; this release adopts and imports them
    Given the previous release, validating against the stored schema, edited the content "50000000-0000-4000-8000-000000000001" with the 3.0.0 starter titled "Written by the previous release"
    And the previous release PATCHed the stored schema of the app "40000000-0000-4000-8000-000000000001" back at version "3.1.0"
    When the CMS starts again
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "schemaRevision": 2, "latestSchemaRevision": 3, "schemaStatus": "current", "schemaVersion": "3.0.0" }
      """
    And the response field "schema" should be exactly the compiled schema of revision 2 of the app "40000000-0000-4000-8000-000000000001"
    And the stored schema of the app "40000000-0000-4000-8000-000000000001" should hold no "x-cms-ref"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/3"
    Then the response should match:
      """
      { "schemaVersion": "3.1.0", "source": "legacy", "active": false }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "previousReleaseEdit": false, "schemaRevision": 2, "data": { "title": "Written by the previous release" }, "version": { "source": "adopted", "schemaRevision": 2, "hasReferences": true } }
      """
