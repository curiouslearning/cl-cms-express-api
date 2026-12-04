Feature: Linking a schema app to its engine (spec 040, CLT-133)
  A game's gameplay data schema belongs to its engine: an admin links a schema app to at most one engine, and an
  engine has at most one app. The seeded app "Feed The Monster" (40000000-…-0001) starts unlinked; the engines are
  "ftm" and "crwp".

  Scenario: An existing app starts unlinked, in the list and in its detail
    Given I am signed in as a contributor
    When I GET "/api/apps"
    Then the response status should be 200
    And the response list should contain an item matching:
      """
      { "name": "Feed The Monster", "engineSlug": null }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001"
    Then the response field "engineSlug" should equal null

  Scenario: An admin links an app to a free engine; nothing else about the app changes
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "ftm" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "name": "Feed The Monster", "engineSlug": "ftm", "schemaRevision": 1, "latestSchemaRevision": 1, "contentCount": 1, "schemaStatus": "current" }
      """
    When I GET "/api/apps"
    Then the response list should contain an item matching:
      """
      { "name": "Feed The Monster", "engineSlug": "ftm" }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response should be a list of 1 item

  Scenario: An admin creates an app linked to an engine, with or without a first schema version
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Cat books", "url": "https://books.example.org/", "engineSlug": "crwp" }
      """
    Then the response status should be 201
    And the response should match:
      """
      { "name": "Cat books", "engineSlug": "crwp", "schemaStatus": "needs-import" }
      """

  Scenario: An engine slug is trimmed before it is checked and stored
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "  ftm  " }
      """
    Then the response status should be 200
    And the response field "engineSlug" should equal "ftm"
    When I GET "/api/engines/ftm/schema"
    Then the response field "app.name" should equal "Feed The Monster"

  Scenario: An engine linked to an app cannot be linked to another; nothing changes
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "ftm" }
      """
    And I POST "/api/apps" with:
      """
      { "name": "Other FTM", "url": "https://other.example.org/", "engineSlug": "ftm" }
      """
    Then the response status should be 409
    And the error code should be "ENGINE_ALREADY_LINKED"
    And the response field "error.details" should equal { "engineSlug": "ftm", "appId": "40000000-0000-4000-8000-000000000001", "appName": "Feed The Monster" }
    When I POST "/api/apps" with:
      """
      { "name": "Other FTM", "url": "https://other.example.org/" }
      """
    Then the response status should be 201
    And I remember the response field "id" as "other"
    When I PATCH "/api/apps/{{other}}" with:
      """
      { "engineSlug": "ftm", "name": "Renamed" }
      """
    Then the response status should be 409
    And the error code should be "ENGINE_ALREADY_LINKED"
    When I GET "/api/apps/{{other}}"
    Then the response should match:
      """
      { "name": "Other FTM", "engineSlug": null }
      """

  Scenario: Re-linking an app to its own engine is not a conflict
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "ftm" }
      """
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "ftm" }
      """
    Then the response status should be 200
    And the response field "engineSlug" should equal "ftm"

  Scenario: An unknown engine, or a slug that is only reserved, is refused with 400; nothing changes
    Given I am signed in as an admin
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "word-builder", "confirmed": true }
      """
    Then the response status should be 201
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "word-builder" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details" should equal [{ "path": ["engineSlug"], "message": "Unknown engine \"word-builder\"" }]
    When I POST "/api/apps" with:
      """
      { "name": "Nowhere", "url": "https://nowhere.example.org/", "engineSlug": "nope" }
      """
    Then the response status should be 400
    And the response field "error.details" should equal [{ "path": ["engineSlug"], "message": "Unknown engine \"nope\"" }]
    When I GET "/api/apps"
    Then the response should be a list of 1 item
    And the response list should contain an item matching:
      """
      { "name": "Feed The Monster", "engineSlug": null }
      """

  Scenario Outline: Malformed engine slugs are refused with 400
    Given I am signed in as an admin
    When I <method> "<path>" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | method | path                                               | body                                                                  |
      | PATCH  | /api/apps/40000000-0000-4000-8000-000000000001     | { "engineSlug": "" }                                                  |
      | PATCH  | /api/apps/40000000-0000-4000-8000-000000000001     | { "engineSlug": 7 }                                                   |
      | PATCH  | /api/apps/40000000-0000-4000-8000-000000000001     | { "engineSlug": "{{pad 1 kB}}" }                                      |
      | POST   | /api/apps                                          | { "name": "N", "url": "https://n.example.org/", "engineSlug": null }  |

  Scenario: Unlinking frees the engine; an app can move to another free engine
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "ftm" }
      """
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": null }
      """
    Then the response status should be 200
    And the response field "engineSlug" should equal null
    When I POST "/api/apps" with:
      """
      { "name": "New FTM", "url": "https://new.example.org/", "engineSlug": "ftm" }
      """
    Then the response status should be 201
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "crwp" }
      """
    Then the response status should be 200
    And the response field "engineSlug" should equal "crwp"

  Scenario: Deleting a linked app frees its engine
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Cat books", "url": "https://books.example.org/", "engineSlug": "crwp" }
      """
    And I remember the response field "id" as "cat"
    And I DELETE "/api/apps/{{cat}}"
    Then the response status should be 204
    When I POST "/api/apps" with:
      """
      { "name": "Cat books again", "url": "https://books.example.org/", "engineSlug": "crwp" }
      """
    Then the response status should be 201

  Scenario Outline: Only admins link apps
    Given I am signed in as <role>
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "ftm" }
      """
    Then the response status should be 403

    Examples:
      | role          |
      | an editor     |
      | a contributor |

  Scenario: Deprecated: a refused link saves no schema version from the same patch
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "nope", "schema": { "x-schema-version": "9.0.0", "type": "object", "additionalProperties": false, "properties": {} } }
      """
    Then the response status should be 400
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response should be a list of 1 item
