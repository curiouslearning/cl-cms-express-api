Feature: Start-up sync and the previous release's writes (spec 017, contract §8.2, §8.3.4, research R16, R21)
  At start-up the CMS imports and activates the schema of each app without a version (as `system`), imports a schema
  the previous release wrote into an app as a new, inactive version, and adopts the contents the previous release
  wrote as content versions. It is idempotent and never fails the start-up. A write of this release adopts the
  previous release's last write first.

  The seed's FTM app (40000000-0000-4000-8000-000000000001) has revision 1 (2.1.0), active; its English starter is
  50000000-0000-4000-8000-000000000001.

  Scenario: An app without a version is imported and activated; its matching contents are adopted, idempotently
    Given the previous release registered the app "Legacy Closed" at "https://closed.example.org/" with the schema:
      """
      { "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false, "required": ["title"], "properties": { "title": { "type": "string" } } }
      """
    And the previous release created the content "Old" in "en" of the app "{{previousApp}}" with:
      """
      { "title": "written by the previous release" }
      """
    And the previous release created the content "Odd" in "fr" of the app "{{previousApp}}" stamped "0.9.0" with:
      """
      { "title": "stamped with a version the app never had" }
      """
    When the CMS starts again
    And I am signed in as an admin
    And I GET "/api/apps/{{previousApp}}"
    Then the response should match:
      """
      { "schemaRevision": 1, "latestSchemaRevision": 1, "schemaStatus": "current", "schemaVersion": "1.0.0" }
      """
    When I GET "/api/apps/{{previousApp}}/schema"
    Then the response should match:
      """
      { "revision": 1, "source": "legacy", "createdBy": "system", "active": true }
      """
    When I GET "/api/apps/{{previousApp}}/schema/activations"
    Then the response list should have "activatedBy" values "system"
    When I GET "/api/apps/{{previousApp}}/contents"
    Then the response list should contain an item matching:
      """
      { "name": "Old", "schemaRevision": 1, "publicStatus": "served", "previousReleaseEdit": false }
      """
    And the response list should contain an item matching:
      """
      { "name": "Odd", "schemaRevision": null, "versions": [], "publicStatus": "legacy" }
      """
    When the CMS starts again
    And I GET "/api/apps/{{previousApp}}/schema/versions"
    Then the response should be a list of 1 item
    When I GET "/api/apps/{{previousApp}}/schema/activations"
    Then the response should be a list of 1 item
    When I GET "/api/apps/{{previousApp}}/contents"
    Then the response should be a list of 2 items
    And the response field "1.name" should equal "Old"
    And the response field "1.versions" should be a list whose "createdBy" values are "editor@curiouslearning.org"
    And the response field "1.versions" should be a list whose "schemaRevision" values are "1"

  Scenario: Adopted references stay unresolved without PUBLIC_API_BASE (409 CONTENT_NOT_RESOLVED)
    Given the previous release registered the app "Legacy Refs" at "https://refs.example.org/" with the schema:
      """
      { "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false, "properties": { "letter": { "type": "object", "x-cms-ref": ["grapheme"], "required": ["type", "id"], "additionalProperties": false, "properties": { "type": { "enum": ["grapheme"] }, "id": { "type": "string", "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$" } } } } }
      """
    And the previous release created the content "Letters" in "en" of the app "{{previousApp}}" with:
      """
      { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001" } }
      """
    When the CMS starts again
    And I GET "/api/public/contents/{{legacy}}" without credentials
    Then the response status should be 409
    And the error code should be "CONTENT_NOT_RESOLVED"
    Given I am signed in as an editor
    When I GET "/api/apps/{{previousApp}}/contents/{{legacy}}"
    Then the response should match:
      """
      { "publicStatus": "not-resolved", "resolvedAt": null, "version": { "source": "adopted", "hasReferences": true } }
      """
    And the response field "outdatedReferences" should equal [ { "path": "/letter", "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001", "reason": "snapshot-stale" } ]
    When I POST "/api/apps/{{previousApp}}/contents/{{legacy}}/resolve" with:
      """
      {}
      """
    Then the response status should be 200
    And the response field "publicStatus" should equal "served"
    When I GET "/api/public/contents/{{legacy}}" without credentials
    Then the response status should be 200
    And the response field "letter.text" should equal "a"

  Scenario: With PUBLIC_API_BASE, adopted references are resolved with it
    Given the public API base is "https://api.example.org"
    And the previous release registered the app "Legacy Refs" at "https://refs.example.org/" with the schema:
      """
      { "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false, "properties": { "letter": { "type": "object", "x-cms-ref": ["grapheme"], "required": ["type", "id"], "additionalProperties": false, "properties": { "type": { "enum": ["grapheme"] }, "id": { "type": "string", "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$" } } } } }
      """
    And the previous release created the content "Letters" in "en" of the app "{{previousApp}}" with:
      """
      { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001" } }
      """
    When the CMS starts again
    And I GET "/api/public/contents/{{legacy}}" without credentials
    Then the response status should be 200
    And the response field "letter.text" should equal "a"
    And the response header "X-Content-Schema-Version" should be "1.0.0"

  Scenario: A schema the previous release wrote with a greater version becomes a new, inactive version; its contents are adopted for it
    Given the previous release wrote the FTM schema at version "2.2.0" into the app "40000000-0000-4000-8000-000000000001"
    And the previous release edited the content "50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Edited for 2.2.0"
    When the CMS starts again
    And I am signed in as an admin
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "schemaRevision": 1, "latestSchemaRevision": 2, "schemaStatus": "current", "schemaVersion": "2.1.0" }
      """
    And the response field "schema" should be exactly the compiled schema of the FTM definition fixture
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2"
    Then the response should match:
      """
      { "schemaVersion": "2.2.0", "source": "legacy", "createdBy": "system", "active": false }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "previousReleaseEdit": false, "schemaRevision": 1 }
      """
    And the response field "data" should be exactly the English starter fixture
    And the response field "versions" should be a list whose "schemaRevision" values are "1, 2"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?schemaRevision=2"
    Then the response field "data.title" should equal "Edited for 2.2.0"
    And the response field "version.source" should equal "adopted"
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response body should be exactly the English starter fixture

  Scenario: A schema the previous release wrote without a new version string cannot be imported: needs-import, start-up continues
    Given the previous release wrote the FTM schema still at version "2.1.0" but also requiring the string "studio" into the app "40000000-0000-4000-8000-000000000001"
    And I am signed in as an admin
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response field "schemaStatus" should equal "needs-import"
    And the response field "schemaProblems" should be a list whose "code" values are "SCHEMA_VERSION_TAKEN"
    When the CMS starts again
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "schemaStatus": "needs-import", "schemaRevision": 1, "latestSchemaRevision": 1 }
      """
    And the response field "schema.properties.studio" should equal { "type": "string" }
    When I GET "/api/apps"
    Then the response status should be 200

  Scenario: A content edited by the previous release is adopted at start-up; one whose stamp names no version stays flagged
    Given the previous release edited the content "50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Edited"
    And I am signed in as an admin
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response field "previousReleaseEdit" should equal true
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/1/readiness"
    Then the response field "blocking" should be a list whose "reason" values are "previous-release-edit"
    When the CMS starts again
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "previousReleaseEdit": false, "version": { "source": "adopted", "createdBy": "editor@curiouslearning.org", "served": true } }
      """
    And the response field "data.title" should equal "Edited"
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response field "title" should equal "Edited"
    Given the previous release edited the content "50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Stamped oddly" stamped "9.9.9"
    When the CMS starts again
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response field "previousReleaseEdit" should equal true

  Scenario: A write adopts the previous release's last edit first: its version is listed before the editor's
    Given the previous release edited the content "50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Edited"
    And I am signed in as an editor
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Mine"
    Then the response status should be 200
    And the response field "previousReleaseEdit" should equal false
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions"
    Then the response list should have "source" values "editor, adopted, adopted"
    And the response field "1.createdBy" should equal "editor@curiouslearning.org"
    And the response field "0.createdBy" should equal "editor@curiouslearning.org"
    And the response field "2.id" should equal "70000000-0000-4000-8000-000000000001"

  Scenario Outline: A refused write of a document the previous release edited adopts nothing (Git Issue #71)
    Given the previous release edited the content "50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Edited"
    And I am signed in as an editor
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      <body>
      """
    Then the response status should be <status>
    And the error code should be "<code>"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions"
    Then the response list should have "source" values "adopted"

    Examples:
      | body                                                                                  | status | code                    |
      | { "langCode": "en", "schemaRevision": 1 }                                             | 400    | VALIDATION_ERROR        |
      | { "langCode": "zz" }                                                                  | 400    | VALIDATION_ERROR        |
      | { "schemaRevision": 9, "data": {} }                                                   | 422    | SCHEMA_REVISION_UNKNOWN |
      | { "basedOnVersionId": "70000000-0000-4000-8000-000000000099", "data": {} }            | 422    | CONTENT_VERSION_UNKNOWN |
      | { "data": {} }                                                                        | 422    | CONTENT_INVALID         |

  Scenario: A rename to a taken name of a document the previous release edited adopts nothing (Git Issue #71)
    Given the previous release edited the content "50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Edited"
    And I am signed in as an editor
    And I POST the English starter fixture as "Other" in "en" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "name": "Other" }
      """
    Then the response status should be 409
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions"
    Then the response list should have "source" values "adopted"

  Scenario: A language change alone still adopts the previous release's edit first, and copies it (Git Issue #71)
    Given the previous release edited the content "50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Edited"
    And I am signed in as an editor
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "langCode": "fr" }
      """
    Then the response status should be 200
    And the response field "langCode" should equal "fr"
    And the response field "data.title" should equal "Edited"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions"
    Then the response list should have "source" values "editor, adopted, adopted"

  Scenario: An app the previous release left without an importable schema keeps validating against its stored schema
    Given the previous release registered the app "Legacy Open" at "https://open.example.org/" with the schema:
      """
      { "x-schema-version": "1.0.0", "type": "object" }
      """
    When the CMS starts again
    And I am signed in as an editor
    And I POST "/api/apps/{{previousApp}}/contents" with:
      """
      { "name": "Anything", "langCode": "en", "data": { "whatever": true } }
      """
    Then the response status should be 201
    And the response should match:
      """
      { "schemaVersion": "1.0.0", "versions": [], "version": null, "publicStatus": "legacy" }
      """
    When I POST "/api/apps/{{previousApp}}/contents" with:
      """
      { "name": "Targeted", "langCode": "en", "schemaRevision": 1, "data": {} }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_REVISION_UNKNOWN"
