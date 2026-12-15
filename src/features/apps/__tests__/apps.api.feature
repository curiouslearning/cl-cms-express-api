Feature: Apps API (spec 010)
  Signed-in users read apps; admins register, change and delete them. The seed holds "Feed The Monster"
  (40000000-0000-4000-8000-000000000001, http://localhost:5720/, schema 2.1.0: its version 1, active) with one English
  content.

  # ── Apps: reading ─────────────────────────────────────────────────────────────────────────────────────────────

  Scenario: Listing apps, by name, with their content count and without schema details
    Given I am signed in as a contributor
    When I GET "/api/apps"
    Then the response status should be 200
    And the response should be a list of 1 item
    And the response field "0" should equal { "id": "40000000-0000-4000-8000-000000000001", "name": "Feed The Monster", "url": "http://localhost:5720/", "schemaVersion": "2.1.0", "contentCount": 1, "createdAt": "2026-10-13T00:00:00.000Z", "updatedAt": "2026-10-13T00:00:00.000Z", "schemaRevision": 1, "latestSchemaRevision": 1, "schemaStatus": "current", "engineSlug": null }

  Scenario: Apps are listed by name
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Alpha Game", "url": "https://alpha.example.org/" }
      """
    And I POST "/api/apps" with:
      """
      { "name": "zeta game", "url": "https://zeta.example.org/" }
      """
    And I GET "/api/apps"
    Then the response should be a list of 3 items
    And the response field "0.name" should equal "Alpha Game"
    And the response field "1.name" should equal "Feed The Monster"
    And the response field "2.name" should equal "zeta game"
    And the response field "2.contentCount" should equal 0

  Scenario: Reading an app returns its schema, its schema URL and when the schema was fetched
    Given I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    And the response should match:
      """
      {
        "id": "40000000-0000-4000-8000-000000000001", "name": "Feed The Monster", "url": "http://localhost:5720/",
        "schemaVersion": "2.1.0", "contentCount": 1, "createdBy": "admin@curiouslearning.org",
        "schemaUrl": "http://localhost:5720/content-schema.json", "schemaFetchedAt": null,
        "createdAt": "2026-10-13T00:00:00.000Z", "updatedAt": "2026-10-13T00:00:00.000Z",
        "schemaRevision": 1, "latestSchemaRevision": 1, "schemaStatus": "current"
      }
      """
    And the response field "schema" should be exactly the compiled schema of the FTM definition fixture
    And the response field "schemaProblems" should be absent

  Scenario: Reading an unknown app is 404, a malformed id 400
    Given I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    When I GET "/api/apps/not-a-uuid"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Reading apps needs a signed-in caller
    Given I am not signed in
    When I GET "/api/apps"
    Then the response status should be 401
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response status should be 401

  # ── Apps: creating (spec 017: the CMS owns the schema; creating an app never fetches one) ────────────────────

  Scenario: An admin registers an app without a schema; nothing is fetched, and it needs a first version
    Given I am signed in as an admin
    And "https://garden.example.org/play/content-schema.json" serves the schema:
      """
      { "x-schema-version": "2.0.0", "type": "object", "additionalProperties": false, "required": ["title"], "properties": { "title": { "type": "string" } } }
      """
    When I POST "/api/apps" with:
      """
      { "name": "  Word Garden ", "url": " https://garden.example.org/play?mode=kid " }
      """
    Then the response status should be 201
    And no schema should have been fetched
    And the response header "Location" should match "^/api/apps/[0-9a-f-]{36}$"
    And the response header "Deprecation" should be absent
    And the response should match:
      """
      {
        "name": "Word Garden", "url": "https://garden.example.org/play?mode=kid", "schemaVersion": "",
        "contentCount": 0, "createdBy": "admin@curiouslearning.org",
        "schemaUrl": "https://garden.example.org/play/content-schema.json", "schemaFetchedAt": null,
        "schemaRevision": null, "latestSchemaRevision": null, "schemaStatus": "needs-import"
      }
      """
    And the response field "schemaProblems" should be a list whose "code" values are "SCHEMA_MISSING"
    And the response field "createdAt" should match "^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$"
    And I remember the response field "id" as "garden"
    When I GET "/api/apps/{{garden}}/schema"
    Then the response status should be 404
    Given I am signed in as an editor
    When I POST "/api/apps/{{garden}}/contents" with:
      """
      { "name": "Too early", "langCode": "en", "data": { "title": "x" } }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_REVISION_UNKNOWN"
    Given I am signed in as an admin
    When I POST "/api/apps/{{garden}}/schema/versions" with:
      """
      { "baseRevision": null, "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [ { "key": "title", "required": true, "node": { "type": "string" } } ] } } }
      """
    Then the response status should be 201
    And the response field "active" should equal true
    When I GET "/api/apps/{{garden}}"
    Then the response should match:
      """
      { "schemaRevision": 1, "latestSchemaRevision": 1, "schemaStatus": "current", "schemaVersion": "1.0.0" }
      """
    And the response field "schemaProblems" should be absent
    Given I am signed in as an editor
    When I POST "/api/apps/{{garden}}/contents" with:
      """
      { "name": "On time", "langCode": "en", "data": { "title": "x" } }
      """
    Then the response status should be 201
    And no schema should have been fetched

  Scenario: Importing from the app URL stays an explicit, one-time action of an admin
    Given I am signed in as an admin
    And "https://garden.example.org/content-schema.json" serves the schema:
      """
      { "x-schema-version": "2.0.0", "type": "object", "additionalProperties": false, "required": ["title"], "properties": { "title": { "type": "string" } } }
      """
    When I POST "/api/apps" with:
      """
      { "name": "Word Garden", "url": "https://garden.example.org/" }
      """
    And I remember the response field "id" as "garden"
    Then no schema should have been fetched
    When I POST "/api/apps/{{garden}}/schema/import" with:
      """
      { "from": "app-url" }
      """
    Then the response status should be 200
    And the schema should have been fetched from "https://garden.example.org/content-schema.json"
    And the response should match:
      """
      { "ok": true, "source": "import-app-url", "sourceUrl": "https://garden.example.org/content-schema.json", "definition": { "schemaVersion": "2.0.0" } }
      """
    When I GET "/api/apps/{{garden}}/schema/versions"
    Then the response should be a list of 0 items

  Scenario: The fetch time follows the version in force: a first version imported from the app URL, then activations (Git Issue #73)
    Given I am signed in as an admin
    And "https://garden.example.org/content-schema.json" serves the schema:
      """
      { "x-schema-version": "2.0.0", "type": "object", "additionalProperties": false, "required": ["title"], "properties": { "title": { "type": "string" } } }
      """
    When I POST "/api/apps" with:
      """
      { "name": "Word Garden", "url": "https://garden.example.org/" }
      """
    And I remember the response field "id" as "garden"
    And I POST "/api/apps/{{garden}}/schema/import" with:
      """
      { "from": "app-url" }
      """
    Then the response status should be 200
    When I POST "/api/apps/{{garden}}/schema/versions" with:
      """
      { "baseRevision": null, "importedFrom": { "source": "import-app-url", "sourceUrl": "https://garden.example.org/content-schema.json" }, "definition": { "format": "cms-definition/1", "schemaVersion": "2.0.0", "root": { "type": "object", "fields": [ { "key": "title", "required": true, "node": { "type": "string" } } ] } } }
      """
    Then the response status should be 201
    And I remember the response field "createdAt" as "fetched"
    When I GET "/api/apps/{{garden}}"
    Then the response field "schemaFetchedAt" should be the remembered "fetched"
    When I POST "/api/apps/{{garden}}/schema/versions" with:
      """
      { "baseRevision": 1, "definition": { "format": "cms-definition/1", "schemaVersion": "2.1.0", "root": { "type": "object", "fields": [ { "key": "title", "required": true, "node": { "type": "string" } }, { "key": "subtitle", "node": { "type": "string" } } ] } } }
      """
    Then the response status should be 201
    When I POST "/api/apps/{{garden}}/schema/versions/2/activate"
    Then the response status should be 200
    When I GET "/api/apps/{{garden}}"
    Then the response should match:
      """
      { "schemaRevision": 2, "schemaVersion": "2.1.0", "schemaFetchedAt": null }
      """
    When I POST "/api/apps/{{garden}}/schema/versions/1/activate"
    Then the response status should be 200
    When I GET "/api/apps/{{garden}}"
    Then the response field "schemaRevision" should equal 1
    And the response field "schemaFetchedAt" should be the remembered "fetched"

  Scenario: Deprecated: an uploaded schema is imported and saved as the app's active revision 1
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Uploaded", "url": "https://uploaded.example.org/", "schema": { "x-schema-version": "2.0.0", "type": "object", "additionalProperties": false, "required": ["title"], "properties": { "title": { "type": "string" } } } }
      """
    Then the response status should be 201
    And the response header "Deprecation" should be "@1792627200"
    And the response header "Link" should match "^</api/apps/[0-9a-f-]{36}/schema/versions>; rel=\"successor-version\"$"
    And the response should match:
      """
      { "schemaVersion": "2.0.0", "schemaRevision": 1, "latestSchemaRevision": 1, "schemaStatus": "current", "schemaFetchedAt": null,
        "schema": { "x-schema-version": "2.0.0", "type": "object", "required": ["title"], "additionalProperties": false, "properties": { "title": { "type": "string" } } } }
      """
    And I remember the response field "id" as "uploaded"
    When I GET "/api/apps/{{uploaded}}/schema"
    Then the response should match:
      """
      { "revision": 1, "source": "import-upload", "sourceUrl": null, "active": true, "createdBy": "admin@curiouslearning.org" }
      """
    When I GET "/api/apps/{{uploaded}}/schema/activations"
    Then the response list should have "activatedBy" values "admin@curiouslearning.org"

  Scenario: Deprecated: an uploaded schema carrying the x-cms-source annotation keeps it (contract v3 §5)
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Annotated", "url": "https://annotated.example.org/", "schema": { "x-schema-version": "2.1.0", "type": "object", "additionalProperties": false, "properties": { "StoneText": { "type": "string", "x-cms-source": "grapheme" }, "PromptText": { "type": "string", "x-cms-source": ["grapheme", "word"] } } } }
      """
    Then the response status should be 201
    And the response field "schemaVersion" should equal "2.1.0"
    And the response field "schema.properties.PromptText.x-cms-source" should equal ["grapheme", "word"]

  Scenario Outline: Deprecated: a schema that cannot be imported, or imports with errors, is 422 and creates nothing
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "A", "url": "https://a.example.org/", "schema": <schema> }
      """
    Then the response status should be 422
    And the error code should be "<code>"
    When I GET "/api/apps"
    Then the response should be a list of 1 item

    Examples:
      | schema                                                                                         | code                      |
      | { "type": "object" }                                                                           | IMPORT_FAILED             |
      | { "x-schema-version": 2 }                                                                      | IMPORT_FAILED             |
      | { "x-schema-version": "1.0.0", "type": "nope" }                                                | IMPORT_FAILED             |
      | { "x-schema-version": "1.0.0", "foo": 1 }                                                      | IMPORT_FAILED             |
      | { "x-schema-version": "1.0.0", "$ref": "https://elsewhere.example.org/s.json" }                | IMPORT_FAILED             |
      | { "type": "object", "additionalProperties": false, "properties": {} }                          | SCHEMA_DEFINITION_INVALID |
      | { "x-schema-version": "v1", "type": "object", "additionalProperties": false, "properties": {} } | SCHEMA_DEFINITION_INVALID |

  Scenario: An app name is unique, case-sensitively
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Feed The Monster", "url": "https://other.example.org/" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"
    When I POST "/api/apps" with:
      """
      { "name": "feed the monster", "url": "https://other.example.org/" }
      """
    Then the response status should be 201

  Scenario Outline: Invalid app bodies are refused with 400
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path.0" should equal "<field>"

    Examples:
      | body                                                                    | field  |
      | { "name": "  ", "url": "https://a.example.org/" }                       | name   |
      | { "name": "{{pad 1 kB}}", "url": "https://a.example.org/" }             | name   |
      | { "name": "A", "url": "ftp://a.example.org/" }                          | url    |
      | { "name": "A", "url": "/relative/path" }                                | url    |
      | { "name": "A", "url": "javascript:alert(1)" }                           | url    |
      | { "name": "A", "url": "https://a.example.org/", "schema": [] }          | schema |
      | { "name": "A", "url": "https://a.example.org/", "schema": "text" }      | schema |

  Scenario: Unknown fields are refused
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "A", "url": "https://a.example.org/", "schemaVersion": "9.9.9" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: An app body over 100 kB is accepted
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Big", "url": "https://big.example.org/", "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [ { "key": "title", "node": { "type": "string", "default": "{{pad 300 kB}}" } } ] } } }
      """
    Then the response status should be 201

  Scenario: Bodies over 5 MB are refused with 413, other routes keep 100 kB, and anonymous bodies are not read
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Huge", "url": "https://huge.example.org/", "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [ { "key": "title", "node": { "type": "string", "default": "{{pad 5200 kB}}" } } ] } } }
      """
    Then the response status should be 413
    And the error code should be "PAYLOAD_TOO_LARGE"
    When I POST "/api/languages" with:
      """
      { "code": "xx", "displayName": "{{pad 200 kB}}" }
      """
    Then the response status should be 413
    Given I am not signed in
    When I POST "/api/apps" with:
      """
      { "name": "Huge", "url": "https://huge.example.org/", "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [ { "key": "title", "node": { "type": "string", "default": "{{pad 300 kB}}" } } ] } } }
      """
    Then the response status should be 401

  Scenario: The 5 MB limit and parsing after sign-in hold whatever the path's case
    Given I am not signed in
    When I POST "/API/APPS" with:
      """
      { "name": "Huge", "url": "https://huge.example.org/", "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [ { "key": "title", "node": { "type": "string", "default": "{{pad 300 kB}}" } } ] } } }
      """
    Then the response status should be 401
    Given I am signed in as an admin
    When I POST "/API/Apps" with:
      """
      { "name": "Big", "url": "https://big.example.org/", "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [ { "key": "title", "node": { "type": "string", "default": "{{pad 300 kB}}" } } ] } } }
      """
    Then the response status should be 201

  Scenario Outline: An app URL with a username or password is refused, and its credentials are never echoed
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Secret Game", "url": "<url>" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path.0" should equal "url"
    And the response body should not contain "pw"
    And no schema should have been fetched
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "url": "<url>" }
      """
    Then the response status should be 400
    And the response field "error.details.0.path.0" should equal "url"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response field "url" should equal "http://localhost:5720/"

    Examples:
      | url                        |
      | http://user:pw@games.test/ |
      | https://pw@games.test/ftm/ |
      | http://:pw@games.test/     |

  # ── Apps: changing and deleting ───────────────────────────────────────────────────────────────────────────────

  Scenario: Renaming an app and changing its URL changes its schema URL, not its schema
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "name": " FTM ", "url": "https://ftm.example.org/game/" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "name": "FTM", "url": "https://ftm.example.org/game/", "schemaUrl": "https://ftm.example.org/game/content-schema.json", "schemaVersion": "2.1.0", "schemaFetchedAt": null }
      """
    And the response field "updatedAt" should match "^(?!2026-10-13T00:00:00.000Z)"

  Scenario: Deprecated: a patched schema is saved as a new version on the latest revision, not activated
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with the FTM schema at version "2.2.0"
    Then the response status should be 200
    And the response header "Deprecation" should be "@1792627200"
    And the response header "Link" should match "^</api/apps/40000000-0000-4000-8000-000000000001/schema/versions>; rel=\"successor-version\"$"
    And the response should match:
      """
      { "schemaVersion": "2.1.0", "schemaRevision": 1, "latestSchemaRevision": 2, "schemaStatus": "current" }
      """
    And the response field "schema" should be exactly the compiled schema of the FTM definition fixture
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema"
    Then the response field "revision" should equal 1
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2"
    Then the response should match:
      """
      { "revision": 2, "schemaVersion": "2.2.0", "source": "import-upload", "active": false, "latest": true, "createdBy": "admin@curiouslearning.org" }
      """
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with the FTM schema at version "2.2.0"
    Then the response status should be 200
    And the response field "latestSchemaRevision" should equal 2
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with the FTM schema at version "2.1.0"
    Then the response status should be 409
    And the error code should be "SCHEMA_VERSION_TAKEN"
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with the FTM schema at version "2.0.5"
    Then the response status should be 409
    And the error code should be "SCHEMA_VERSION_NOT_GREATER"
    And the response field "error.details.latestSchemaVersion" should equal "2.2.0"

  Scenario: Deprecated: a schema patched onto an app without a version becomes its active revision 1
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Later", "url": "https://later.example.org/" }
      """
    And I remember the response field "id" as "later"
    And I PATCH "/api/apps/{{later}}" with the FTM schema at version "1.0.0"
    Then the response status should be 200
    And the response should match:
      """
      { "schemaVersion": "1.0.0", "schemaRevision": 1, "latestSchemaRevision": 1, "schemaStatus": "current", "engineSlug": null }
      """

  Scenario: An empty patch returns the app unchanged
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      {}
      """
    Then the response status should be 200
    And the response field "updatedAt" should equal "2026-10-13T00:00:00.000Z"

  Scenario: Patching to a taken name, an unusable schema or an unknown app fails
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Other", "url": "https://other.example.org/" }
      """
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "name": "Other" }
      """
    Then the response status should be 409
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "schema": { "type": "object" } }
      """
    Then the response status should be 422
    And the error code should be "IMPORT_FAILED"
    When I PATCH "/api/apps/40000000-0000-4000-8000-0000000000ff" with:
      """
      { "name": "Ghost" }
      """
    Then the response status should be 404

  Scenario: An app with contents cannot be deleted; without contents it can
    Given I am signed in as an admin
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response status should be 409
    And the error code should be "CONFLICT"
    And the error message should mention "contents"
    When I POST "/api/apps" with:
      """
      { "name": "Short-lived", "url": "https://short.example.org/", "schema": { "x-schema-version": "2.0.0", "type": "object", "additionalProperties": false, "required": ["title"], "properties": { "title": { "type": "string" } } } }
      """
    And I remember the response field "id" as "app"
    And I DELETE "/api/apps/{{app}}"
    Then the response status should be 204
    And the response body should be empty
    When I DELETE "/api/apps/{{app}}"
    Then the response status should be 404
    When I GET "/api/apps/{{app}}/schema/versions"
    Then the response status should be 404

  Scenario Outline: Only admins change apps
    Given I am signed in as <role>
    When I <method> "<path>" with:
      """
      { "name": "Nope", "url": "https://nope.example.org/", "schema": { "x-schema-version": "1.0.0" } }
      """
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

    Examples:
      | role          | method | path                                           |
      | an editor     | POST   | /api/apps                                      |
      | a contributor | POST   | /api/apps                                      |
      | an editor     | PATCH  | /api/apps/40000000-0000-4000-8000-000000000001 |
      | a contributor | PATCH  | /api/apps/40000000-0000-4000-8000-000000000001 |

  Scenario: Only admins delete apps; anonymous callers are 401
    Given I am signed in as an editor
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response status should be 403
    Given I am signed in as a contributor
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response status should be 403
    Given I am not signed in
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response status should be 401

  # ── Deprecated: one-time fetch from the app URL (contract v2 §4; a stub stands in for the apps' servers) ──────

  Scenario: Reloading fetches the schema once and saves it as a new version, not activated; an unchanged schema saves nothing
    Given I am signed in as an admin
    And "http://localhost:5720/content-schema.json" serves the FTM schema at version "2.2.0"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/reload"
    Then the response status should be 200
    And the schema should have been fetched from "http://localhost:5720/content-schema.json"
    And the response header "Deprecation" should be "@1792627200"
    And the response should match:
      """
      { "schemaVersion": "2.1.0", "schemaRevision": 1, "latestSchemaRevision": 2, "schemaFetchedAt": null, "updatedAt": "2026-10-13T00:00:00.000Z", "contentCount": 1 }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2"
    Then the response should match:
      """
      { "schemaVersion": "2.2.0", "source": "import-app-url", "sourceUrl": "http://localhost:5720/content-schema.json", "active": false }
      """
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/reload"
    Then the response status should be 200
    And the response field "latestSchemaRevision" should equal 2

  Scenario: Reloading an app without a version saves the fetched schema as its active revision 1, next to the app's file
    Given I am signed in as an admin
    And "http://games.test/play/content-schema.json" serves the schema:
      """
      { "x-schema-version": "2.0.0", "type": "object", "additionalProperties": false, "required": ["title"], "properties": { "title": { "type": "string" } } }
      """
    When I POST "/api/apps" with:
      """
      { "name": "Indexed Game", "url": "http://games.test/play/index.html?lang=en#start" }
      """
    And I remember the response field "id" as "indexed"
    And I POST "/api/apps/{{indexed}}/schema/reload"
    Then the response status should be 200
    And the schema should have been fetched from "http://games.test/play/content-schema.json"
    And the response should match:
      """
      { "schemaVersion": "2.0.0", "schemaRevision": 1, "schemaStatus": "current", "schemaUrl": "http://games.test/play/content-schema.json" }
      """
    And the response field "schemaFetchedAt" should match "^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$"

  Scenario: A failed reload changes nothing
    Given I am signed in as an admin
    And fetching "http://localhost:5720/content-schema.json" fails with "no answer within 10 s"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/reload"
    Then the response status should be 422
    And the error code should be "SCHEMA_FETCH_FAILED"
    And the error message should mention "http://localhost:5720/content-schema.json"
    And the error message should mention "no answer within 10 s"
    And the response field "error.details" should be absent
    Given "http://localhost:5720/content-schema.json" serves the schema:
      """
      { "x-schema-version": "3.0.0", "type": "nothing" }
      """
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/reload"
    Then the response status should be 422
    And the error code should be "IMPORT_FAILED"
    When I POST "/api/apps" with:
      """
      { "name": "Silent Game", "url": "http://silent.test/game/" }
      """
    And I remember the response field "id" as "silent"
    And I POST "/api/apps/{{silent}}/schema/reload"
    Then the response status should be 422
    And the error code should be "SCHEMA_FETCH_FAILED"
    And the error message should mention "http://silent.test/game/content-schema.json"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "schemaVersion": "2.1.0", "latestSchemaRevision": 1, "schemaFetchedAt": null, "updatedAt": "2026-10-13T00:00:00.000Z" }
      """

  Scenario: Reloading an unknown or malformed app id fetches nothing
    Given I am signed in as an admin
    When I POST "/api/apps/40000000-0000-4000-8000-0000000000ff/schema/reload"
    Then the response status should be 404
    When I POST "/api/apps/not-a-uuid/schema/reload"
    Then the response status should be 400
    And no schema should have been fetched

  Scenario: Only admins reload a schema; anonymous callers are 401
    Given I am signed in as an editor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/reload"
    Then the response status should be 403
    Given I am signed in as a contributor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/reload"
    Then the response status should be 403
    Given I am not signed in
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/reload"
    Then the response status should be 401
    And no schema should have been fetched

  # ── Contents ──────────────────────────────────────────────────────────────────────────────────────────────────
  # The seeded content "English – starter levels" is 50000000-0000-4000-8000-000000000001.

  Scenario: Listing an app's contents, without their documents, optionally for one language
    Given I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 200
    And the response should be a list of 1 item
    And the response should match:
      """
      [{ "id": "50000000-0000-4000-8000-000000000001", "appId": "40000000-0000-4000-8000-000000000001", "name": "English – starter levels", "langCode": "en", "schemaVersion": "2.1.0", "createdAt": "2026-10-13T00:00:00.000Z", "updatedAt": "2026-10-13T00:00:00.000Z" }]
      """
    And the response field "0.data" should be absent
    And the response field "0.publicUrl" should match "/api/public/contents/50000000-0000-4000-8000-000000000001$"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents?lang=en"
    Then the response should be a list of 1 item
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents?lang=fr"
    Then the response status should be 200
    And the response should be a list of 0 items
    When I GET "/api/apps/40000000-0000-4000-8000-0000000000ff/contents"
    Then the response status should be 404
    When I GET "/api/apps/not-a-uuid/contents"
    Then the response status should be 400

  Scenario: Contents are listed by name, then language
    Given I am signed in as an editor
    When I POST the English starter fixture as "Alpha" in "fr" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    And I POST the English starter fixture as "Alpha" in "es" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response should be a list of 3 items
    And the response field "0.langCode" should equal "es"
    And the response field "1.langCode" should equal "fr"
    And the response field "2.name" should equal "English – starter levels"

  Scenario: Reading a content returns its document as stored
    Given I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    And the response should match:
      """
      {
        "id": "50000000-0000-4000-8000-000000000001", "appId": "40000000-0000-4000-8000-000000000001",
        "name": "English – starter levels", "langCode": "en", "schemaVersion": "2.1.0",
        "createdBy": "admin@curiouslearning.org", "updatedBy": "admin@curiouslearning.org"
      }
      """
    And the response field "data" should be exactly the English starter fixture

  Scenario: A content is found only under its own app
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Other", "url": "https://other.example.org/" }
      """
    And I remember the response field "id" as "other"
    And I GET "/api/apps/{{other}}/contents/50000000-0000-4000-8000-000000000001"
    Then the response status should be 404
    When I PATCH "/api/apps/{{other}}/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "name": "Stolen" }
      """
    Then the response status should be 404
    When I DELETE "/api/apps/{{other}}/contents/50000000-0000-4000-8000-000000000001"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/nope"
    Then the response status should be 400

  Scenario: An editor creates a content that matches the app's schema
    Given I am signed in as an editor
    When I POST the English starter fixture as "  French levels " in "fr" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 201
    And the response header "Location" should match "^/api/apps/40000000-0000-4000-8000-000000000001/contents/[0-9a-f-]{36}$"
    And the response should match:
      """
      {
        "appId": "40000000-0000-4000-8000-000000000001", "name": "French levels", "langCode": "fr",
        "schemaVersion": "2.1.0", "createdBy": "editor@curiouslearning.org", "updatedBy": "editor@curiouslearning.org"
      }
      """
    And the response field "data" should be exactly the English starter fixture
    When I GET the returned location
    Then the response status should be 200
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response field "contentCount" should equal 2

  Scenario: A document that does not match is 422 with every problem as a JSON Pointer
    Given I am signed in as an editor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents" with:
      """
      { "name": "Broken", "langCode": "en", "data": { "title": 5, "Levels": [{}], "colour": "red" } }
      """
    Then the response status should be 422
    And the error code should be "CONTENT_INVALID"
    And the error message should mention "Content does not match the schema version 2.1.0 (revision 1"
    And the error details should contain the path "/" with a message mentioning "must have required property 'RightToLeft'"
    And the error details should contain the path "/" with a message mentioning "additional property" and "colour"
    And the error details should contain the path "/title" with a message mentioning "must be string"
    And the error details should contain the path "/Levels/0" with a message mentioning "LevelMeta"

  Scenario: A document must be a JSON object
    Given I am signed in as an editor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents" with:
      """
      { "name": "List", "langCode": "en", "data": [1, 2] }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path.0" should equal "data"

  Scenario: An unknown language is 400; a name is unique per app and language; an unknown app is 404
    Given I am signed in as an editor
    When I POST the English starter fixture as "Klingon" in "tlh" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["langCode"]
    When I POST the English starter fixture as "English – starter levels" in "en" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 409
    And the error code should be "CONFLICT"
    When I POST the English starter fixture as "English – starter levels" in "sw" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 201
    When I POST the English starter fixture as "Lost" in "en" to "/api/apps/40000000-0000-4000-8000-0000000000ff/contents"
    Then the response status should be 404

  Scenario: Unknown fields and missing fields are refused
    Given I am signed in as an editor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents" with:
      """
      { "name": "X", "langCode": "en" }
      """
    Then the response status should be 400
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents" with:
      """
      { "name": "X", "langCode": "en", "data": {}, "schemaVersion": "9" }
      """
    Then the response status should be 400

  Scenario: A full-size language document is accepted; over 5 MB is 413
    Given I am signed in as an editor
    When I POST the English starter fixture with 1200 levels as "Big" in "en" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 201
    And the response field "data.Levels" should be a list of 1200 items
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents" with:
      """
      { "name": "Huge", "langCode": "en", "data": { "title": "{{pad 5200 kB}}" } }
      """
    Then the response status should be 413
    And the error code should be "PAYLOAD_TOO_LARGE"

  Scenario: Renaming a content changes only the content: no content version, no re-validation (A18)
    Given I am signed in as an editor
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "name": "English – level pack 1" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "name": "English – level pack 1", "schemaVersion": "2.1.0", "updatedBy": "editor@curiouslearning.org", "createdBy": "admin@curiouslearning.org" }
      """
    And the response field "updatedAt" should match "^(?!2026-10-13T00:00:00.000Z)"
    And the response field "data" should be exactly the English starter fixture

  Scenario: An empty patch changes nothing
    Given I am signed in as an editor
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      {}
      """
    Then the response status should be 200
    And the response should match:
      """
      { "name": "English – starter levels", "updatedAt": "2026-10-13T00:00:00.000Z", "updatedBy": "admin@curiouslearning.org" }
      """

  Scenario: Patching with an invalid document, a taken name or an unknown language fails
    Given I am signed in as an editor
    When I POST the English starter fixture as "Second" in "en" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    And I remember the response field "id" as "second"
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{second}}" with:
      """
      { "data": { "title": "Only a title" } }
      """
    Then the response status should be 422
    And the error code should be "CONTENT_INVALID"
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{second}}" with:
      """
      { "name": "English – starter levels" }
      """
    Then the response status should be 409
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{second}}" with:
      """
      { "langCode": "tlh" }
      """
    Then the response status should be 400
    And the response field "error.details.0.path" should equal ["langCode"]
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{second}}" with:
      """
      { "langCode": "fr", "name": "English – starter levels" }
      """
    Then the response status should be 200
    And the response field "langCode" should equal "fr"

  Scenario: Deleting a content
    Given I am signed in as an editor
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response status should be 204
    And the response body should be empty
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response field "contentCount" should equal 0

  Scenario: Contributors read contents but do not write them; anonymous callers are 401
    Given I am signed in as a contributor
    When I POST the English starter fixture as "Nope" in "fr" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 403
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "name": "Nope" }
      """
    Then the response status should be 403
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response status should be 403
    Given I am not signed in
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 401
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response status should be 401

  # ── Public contents and launch URLs ───────────────────────────────────────────────────────────────────────────
  # The launched app fetches its content from its own origin, without credentials: any origin may read it.

  Scenario: Anyone fetches a content's document without credentials, from any origin
    Given I am not signed in
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" from origin "http://localhost:5720"
    Then the response status should be 200
    And the response body should be exactly the English starter fixture
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Credentials" should be absent
    And the response header "Cache-Control" should be "no-store"
    And the response header "Content-Type" should match "^application/json"
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response status should be 200
    And the response header "Access-Control-Allow-Origin" should be "*"

  Scenario: The CMS's own origin and session do not turn the public document into a credentialed response
    Given I sign in with a session as an editor
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" from origin "https://cms.example.org"
    Then the response status should be 200
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Credentials" should be absent

  Scenario: A preflight from any origin is answered for the public path only
    When I send a preflight request for GET "/api/public/contents/50000000-0000-4000-8000-000000000001" from origin "https://game.example.net"
    Then the response status should be 204
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Methods" should be "GET, OPTIONS"
    And the response header "Access-Control-Allow-Credentials" should be absent
    When I send a preflight request for GET "/api/apps" from origin "https://game.example.net"
    Then the response status should be 204
    And the response header "Access-Control-Allow-Origin" should be absent

  Scenario: Other API routes still refuse a foreign origin
    Given I am signed in as an editor
    When I GET "/api/apps" from origin "https://game.example.net"
    Then the response status should be 200
    And the response header "Access-Control-Allow-Origin" should be absent

  Scenario: An unknown content is a 404 in the envelope, still readable from any origin
    Given I am not signed in
    When I GET "/api/public/contents/50000000-0000-4000-8000-0000000000ff" from origin "http://localhost:5720"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-store"
    When I GET "/api/public/contents/not-a-uuid" from origin "http://localhost:5720"
    Then the response status should be 400
    And the response header "Access-Control-Allow-Origin" should be "*"

  Scenario: A deleted content is no longer served
    Given I am signed in as an editor
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    And I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response status should be 404

  Scenario: The public document follows edits
    Given I am signed in as an editor
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Edited"
    And I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response field "title" should equal "Edited"

  Scenario: Contents carry the absolute public URL of their document, from the request's origin by default
    Given I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response field "0.publicUrl" should match "^http://127\.0\.0\.1:\d+/api/public/contents/50000000-0000-4000-8000-000000000001$"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response field "publicUrl" should match "^http://127\.0\.0\.1:\d+/api/public/contents/50000000-0000-4000-8000-000000000001$"

  Scenario: PUBLIC_API_BASE sets the origin of public URLs
    Given the public API base is "https://cms-api.example.org"
    And I am signed in as an editor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response field "0.publicUrl" should equal "https://cms-api.example.org/api/public/contents/50000000-0000-4000-8000-000000000001"
    When I POST the English starter fixture as "Copy" in "fr" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response field "publicUrl" should match "^https://cms-api\.example\.org/api/public/contents/[0-9a-f-]{36}$"
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "name": "Renamed" }
      """
    Then the response field "publicUrl" should equal "https://cms-api.example.org/api/public/contents/50000000-0000-4000-8000-000000000001"

  # ── Schema versions (spec 017, contract §8.1) ─────────────────────────────────────────────────────────────────
  # The seed's FTM app has version 1 (the legacy import of 2.1.0), active. "The 3.0.0 change" turns StoneText into a
  # grapheme reference and PromptAudio into a sound reference (quickstart step 4).

  Scenario: The active schema version is the seeded version 1, with its definition and warnings
    Given I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema"
    Then the response status should be 200
    And the response should match:
      """
      { "id": "60000000-0000-4000-8000-000000000001", "appId": "40000000-0000-4000-8000-000000000001", "revision": 1, "schemaVersion": "2.1.0",
        "source": "legacy", "sourceUrl": null, "createdBy": "system", "active": true, "latest": true, "contentCount": 1, "missingContentCount": 0 }
      """
    And the response field "definition" should be exactly the FTM definition fixture
    And the response field "compiled" should be exactly the compiled schema of the FTM definition fixture
    And the response field "warnings" should be a list of 11 items
    And the response field "versionSuggestion.bump" should equal "initial"
    When I GET "/api/apps/40000000-0000-4000-8000-0000000000ff/schema"
    Then the response status should be 404

  Scenario: A legacy app (no version yet) has no active schema; its status tells whether its schema can be imported
    Given the previous release registered the app "Legacy Closed" at "https://closed.example.org/" with the schema:
      """
      { "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false, "properties": {} }
      """
    And I am signed in as an admin
    When I GET "/api/apps/{{previousApp}}"
    Then the response should match:
      """
      { "schemaRevision": null, "latestSchemaRevision": null, "schemaStatus": "current" }
      """
    When I GET "/api/apps/{{previousApp}}/schema"
    Then the response status should be 404
    When I GET "/api/apps/{{previousApp}}/schema/versions"
    Then the response status should be 200
    And the response should be a list of 0 items
    Given the previous release registered the app "Legacy Open" at "https://open.example.org/" with the schema:
      """
      { "x-schema-version": "1.0.0", "type": "object" }
      """
    When I GET "/api/apps/{{previousApp}}"
    Then the response field "schemaStatus" should equal "needs-import"
    And the response field "schemaProblems.0.code" should equal "IMPORT_FAILED"
    When I GET "/api/apps"
    Then the response list should contain an item matching:
      """
      { "name": "Legacy Open", "schemaStatus": "needs-import", "schemaRevision": null }
      """

  Scenario: Listing and reading versions; a malformed revision is 400, an unknown one 404
    Given I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 200
    And the response should be a list of 1 item
    And the response field "0.definition" should be absent
    And the response should match:
      """
      [{ "revision": 1, "schemaVersion": "2.1.0", "active": true, "latest": true, "contentCount": 1, "missingContentCount": 0 }]
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/1"
    Then the response status should be 200
    And the response field "definition" should be exactly the FTM definition fixture
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/0"
    Then the response status should be 400
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/x"
    Then the response status should be 400
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/9"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-0000000000ff/schema/versions"
    Then the response status should be 404

  Scenario: Saving a version creates revision 2, not active; the schema in use does not change
    Given I am signed in as an admin
    When I POST the FTM definition with the 3.0.0 change at "3.0.0" on base 1 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 201
    And the response header "Location" should be "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2"
    And the response should match:
      """
      { "revision": 2, "schemaVersion": "3.0.0", "source": "builder", "createdBy": "admin@curiouslearning.org", "active": false, "latest": true,
        "contentCount": 0, "missingContentCount": 1, "versionSuggestion": { "latest": "2.1.0", "bump": "major", "suggested": "3.0.0" } }
      """
    And the response field "warnings" should contain an item with "code" equal to "NESTED_OBJECT_LISTS"
    And the response field "compiled.$defs.stone.properties.StoneText.x-cms-ref" should equal ["grapheme"]
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema"
    Then the response field "revision" should equal 1
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response should match:
      """
      { "schemaVersion": "2.1.0", "schemaRevision": 1, "latestSchemaRevision": 2, "schemaStatus": "current", "updatedAt": "2026-10-13T00:00:00.000Z" }
      """
    And the response field "schema" should be exactly the compiled schema of the FTM definition fixture
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response list should have "revision" values "2, 1"
    And the response list should have "active" values "false, true"
    And the response list should have "latest" values "true, false"

  Scenario: Saving the latest version again changes nothing; a stale base, a taken and a lower version are 409
    Given I am signed in as an admin
    When I POST the FTM definition with no change at "2.1.0" on base 1 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 200
    And the response field "revision" should equal 1
    When I POST the FTM definition with the 3.0.0 change at "3.0.0" on base 1 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 201
    When I POST the FTM definition with a new title at "3.0.1" on base 1 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 409
    And the error code should be "SCHEMA_REVISION_CONFLICT"
    And the response field "error.details" should equal { "latestRevision": 2 }
    When I POST the FTM definition with a new title at "2.1.0" on base 2 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 409
    And the error code should be "SCHEMA_VERSION_TAKEN"
    And the response field "error.details" should equal { "revision": 1 }
    When I POST the FTM definition with a new title at "2.9.0" on base 2 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 409
    And the error code should be "SCHEMA_VERSION_NOT_GREATER"
    And the response field "error.details.latestSchemaVersion" should equal "3.0.0"
    And the response field "error.details.suggested" should equal "4.0.0"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response should be a list of 2 items

  Scenario: A version that bumps less than suggested is saved with a warning
    Given I am signed in as an admin
    When I POST the FTM definition with the 3.0.0 change at "2.2.0" on base 1 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 201
    And the response field "warnings" should contain an item with "code" equal to "SCHEMA_VERSION_UNDERSTATES_CHANGE"
    And the response field "versionSuggestion.suggested" should equal "3.0.0"

  Scenario: The check suggests the next version against the latest and lists the breaking changes
    Given I am signed in as an admin
    When I check the FTM definition with the 3.0.0 change at "3.0.0" at "/api/apps/40000000-0000-4000-8000-000000000001/schema/check"
    Then the response status should be 200
    And the response should match:
      """
      { "ok": true, "errors": [], "versionSuggestion": { "latest": "2.1.0", "bump": "major", "suggested": "3.0.0", "additiveChanges": [] } }
      """
    And the response field "versionSuggestion.breakingChanges" should be a list whose "path" values are "/Levels/[]/Puzzles/[]/prompt/PromptAudio, /Levels/[]/Puzzles/[]/targetstones/[]/StoneText, /Levels/[]/Puzzles/[]/foilstones/[]/StoneText"
    And the response field "versionSuggestion.breakingChanges" should be a list whose "code" values are "TYPE_CHANGED, TYPE_CHANGED, TYPE_CHANGED"
    And the response field "compiled.x-schema-version" should equal "3.0.0"
    When I check the FTM definition with a new title at "2.1.1" at "/api/apps/40000000-0000-4000-8000-000000000001/schema/check"
    Then the response field "versionSuggestion.suggested" should equal "2.1.1"
    When I check the FTM definition with an optional field "studio" at "2.2.0" at "/api/apps/40000000-0000-4000-8000-000000000001/schema/check"
    Then the response field "versionSuggestion.suggested" should equal "2.2.0"
    And the response field "versionSuggestion.additiveChanges.0.code" should equal "OPTIONAL_FIELD_ADDED"
    When I check the FTM definition with the 3.0.0 change at "2.2.0" at "/api/apps/40000000-0000-4000-8000-000000000001/schema/check"
    Then the response field "warnings" should contain an item with "code" equal to "SCHEMA_VERSION_UNDERSTATES_CHANGE"

  Scenario Outline: A definition with errors is a 422 to save and a 200 with the errors to check
    Given I am signed in as an admin
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions" with:
      """
      { "baseRevision": 1, "definition": <definition> }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_DEFINITION_INVALID"
    And the response field "error.details.errors.0.code" should equal "<code>"
    And the response field "error.details.warnings" should be a list of <warnings> items
    And the response field "error.details.versionSuggestion.latest" should equal "2.1.0"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/check" with:
      """
      { "definition": <definition> }
      """
    Then the response status should be 200
    And the response field "ok" should equal false
    And the response field "errors.0.code" should equal "<code>"
    And the response field "compiled" should equal null

    Examples:
      | definition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | code             | warnings |
      | { "format": "cms-definition/1", "schemaVersion": "9.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "object", "fields": [{ "key": "b", "node": { "type": "object", "fields": [{ "key": "c", "node": { "type": "object", "fields": [{ "key": "d", "node": { "type": "object", "fields": [{ "key": "e", "node": { "type": "object", "fields": [{ "key": "f", "node": { "type": "object", "fields": [{ "key": "g", "node": { "type": "object", "fields": [{ "key": "h", "node": { "type": "object", "fields": [] } }] } }] } }] } }] } }] } }] } }] } }] } } | DEPTH_EXCEEDED   | 6        |
      | { "format": "cms-definition/1", "schemaVersion": "9.0.0", "root": { "type": "object", "fields": [{ "key": "t", "node": { "type": "ref", "definition": "tree" } }] }, "definitions": { "tree": { "type": "array", "items": { "type": "ref", "definition": "tree" } } } }                                                                                                                                                                                                                                                                                                                | DEFINITION_CYCLE | 0        |
      | { "format": "cms-definition/1", "schemaVersion": "9.0.0", "root": { "type": "object", "fields": [{ "key": "p", "node": { "type": "string", "pattern": "(a+)+" } }] } }                                                                                                                                                                                                                                                                                                                                                                                                                 | PATTERN_UNSAFE   | 0        |

  Scenario: A malformed definition is a 400 with the path into the body
    Given I am signed in as an admin
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/check" with:
      """
      { "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "date" } }] } } }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["definition", "root", "fields", 0, "node", "type"]
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions" with:
      """
      { "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [] } } }
      """
    Then the response status should be 400

  Scenario: Importing the FTM schema by upload gives the committed definition; nothing is saved
    Given I am signed in as an admin
    When I import the FTM schema fixture by upload to "/api/apps/40000000-0000-4000-8000-000000000001/schema/import"
    Then the response status should be 200
    And the response should match:
      """
      { "ok": true, "errors": [], "source": "import-upload", "sourceUrl": null, "versionSuggestion": { "latest": "2.1.0", "bump": "none", "suggested": "2.1.0" } }
      """
    And the response field "definition" should be exactly the FTM definition fixture
    And the response field "warnings" should be a list of 11 items
    And the response list "warnings" should have no "code" equal to "IMPORTED_AS_RAW"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response should be a list of 1 item

  Scenario: Importing from the app URL fetches once; fetch and import failures are 422
    Given I am signed in as an admin
    And "http://localhost:5720/content-schema.json" serves the FTM schema at version "2.2.0"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/import" with:
      """
      { "from": "app-url" }
      """
    Then the response status should be 200
    And the schema should have been fetched from "http://localhost:5720/content-schema.json"
    And the response should match:
      """
      { "ok": true, "source": "import-app-url", "sourceUrl": "http://localhost:5720/content-schema.json", "versionSuggestion": { "latest": "2.1.0", "bump": "none", "suggested": "2.1.0" } }
      """
    Given fetching "http://localhost:5720/content-schema.json" fails with "HTTP 500"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/import" with:
      """
      { "from": "app-url" }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_FETCH_FAILED"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/import" with:
      """
      { "from": "upload", "schema": { "$schema": "http://json-schema.org/draft-07/schema#", "type": "object" } }
      """
    Then the response status should be 422
    And the error code should be "IMPORT_FAILED"
    And the error message should mention "2020-12"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/import" with:
      """
      { "from": "elsewhere" }
      """
    Then the response status should be 400

  Scenario: A save records where an imported definition came from
    Given I am signed in as an admin
    When I POST the FTM definition with the 3.0.0 change at "3.0.0" on base 1 imported from an upload to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 201
    And the response field "source" should equal "import-upload"
    And the response field "sourceUrl" should equal null

  Scenario Outline: Only admins save, check and import; anyone signed in reads
    Given I am signed in as <role>
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/<action>" with:
      """
      { "from": "app-url" }
      """
    Then the response status should be 403
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/1"
    Then the response status should be 200

    Examples:
      | role          | action   |
      | an editor     | versions |
      | an editor     | check    |
      | an editor     | import   |
      | a contributor | versions |
      | a contributor | check    |
      | a contributor | import   |

  Scenario: An app created with a definition has it as its active revision 1
    Given I am signed in as an admin
    When I create the app "Builder Game" at "https://builder.example.org/" with the FTM definition with no change at "1.0.0"
    Then the response status should be 201
    And the response should match:
      """
      { "name": "Builder Game", "schemaVersion": "1.0.0", "schemaRevision": 1, "latestSchemaRevision": 1, "schemaStatus": "current", "engineSlug": null }
      """
    And I remember the response field "id" as "built"
    When I GET "/api/apps/{{built}}/schema"
    Then the response should match:
      """
      { "revision": 1, "source": "builder", "createdBy": "admin@curiouslearning.org", "active": true, "versionSuggestion": { "bump": "initial", "suggested": "1.0.0" } }
      """
    When I POST "/api/apps" with:
      """
      { "name": "Broken Builder", "url": "https://broken.example.org/", "definition": { "format": "cms-definition/1", "schemaVersion": "1.0", "root": { "type": "object", "fields": [] } } }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_DEFINITION_INVALID"
    When I GET "/api/apps"
    Then the response list should not contain an item matching:
      """
      { "name": "Broken Builder" }
      """
    When I POST "/api/apps" with:
      """
      { "name": "Both", "url": "https://both.example.org/", "schema": { "x-schema-version": "1.0.0" }, "definition": { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [] } } }
      """
    Then the response status should be 400
