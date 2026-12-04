Feature: Engines API
  As a CMS user
  I want to browse game engines and reserve permanent content slugs
  So that uploads target stable identities

  Scenario: Anonymous callers are rejected
    Given I am not signed in
    When I GET "/api/engines"
    Then the response status should be 401
    And the error code should be "UNAUTHENTICATED"

  Scenario: Callers who are not on the allowlist are rejected
    Given I am signed in as the unlisted user "stranger@example.com"
    When I GET "/api/engines"
    Then the response status should be 401

  Scenario: Listing engines
    Given I am signed in as a contributor
    When I GET "/api/engines"
    Then the response status should be 200
    And the response should be a list of 2 items
    And the response list should contain an item matching:
      """
      { "slug": "ftm", "title": "Feed The Monster", "hasCoreLevel": false, "orientation": "landscape", "cacheable": true }
      """

  Scenario: Fetching an engine that does not exist
    Given I am signed in as an editor
    When I GET "/api/engines/nope"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: Listing the cores of a three-tier engine
    Given I am signed in as an editor
    When I GET "/api/engines/crwp/cores"
    Then the response status should be 200
    And the response should be a list of 2 items
    And the response list should contain an item matching:
      """
      { "engineSlug": "crwp", "slug": "the-cat", "title": "The Cat" }
      """

  Scenario: An editor changes an engine's orientation
    Given I am signed in as an editor
    When I PATCH "/api/engines/ftm" with:
      """
      { "orientation": "auto" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "slug": "ftm", "orientation": "auto" }
      """

  Scenario: An engine is cacheable by default (spec 029)
    Given I am signed in as a contributor
    When I GET "/api/engines/crwp"
    Then the response status should be 200
    And the response should match:
      """
      { "slug": "crwp", "cacheable": true }
      """

  Scenario: An editor turns caching off without touching the orientation (spec 029)
    Given I am signed in as an editor
    When I PATCH "/api/engines/ftm" with:
      """
      { "cacheable": false }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "slug": "ftm", "orientation": "landscape", "cacheable": false }
      """
    When I GET "/api/engines/ftm"
    Then the response should match:
      """
      { "slug": "ftm", "orientation": "landscape", "cacheable": false }
      """

  Scenario: An editor changes orientation and caching together (spec 029)
    Given I am signed in as an editor
    When I PATCH "/api/engines/crwp" with:
      """
      { "orientation": "auto", "cacheable": false }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "slug": "crwp", "orientation": "auto", "cacheable": false }
      """

  Scenario: An empty engine change is rejected (spec 029)
    Given I am signed in as an editor
    When I PATCH "/api/engines/ftm" with:
      """
      {}
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Caching must be a boolean (spec 029)
    Given I am signed in as an editor
    When I PATCH "/api/engines/ftm" with:
      """
      { "cacheable": "no" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Contributors cannot change caching (spec 029)
    Given I am signed in as a contributor
    When I PATCH "/api/engines/ftm" with:
      """
      { "cacheable": false }
      """
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    When I GET "/api/engines/ftm"
    Then the response status should be 200
    And the response should match:
      """
      { "slug": "ftm", "orientation": "landscape", "cacheable": true }
      """

  Scenario: Contributors cannot change engines
    Given I am signed in as a contributor
    When I PATCH "/api/engines/ftm" with:
      """
      { "orientation": "auto" }
      """
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario: Rejecting an unknown orientation
    Given I am signed in as an editor
    When I PATCH "/api/engines/ftm" with:
      """
      { "orientation": "sideways" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Listing reserved engine slugs
    Given I am signed in as a contributor
    When I GET "/api/engine-slugs"
    Then the response status should be 200
    And the response should be a list of 3 items
    And the response list should contain an item matching:
      """
      { "slug": "letter-trace", "initialized": false }
      """

  Scenario: Reserving a new engine slug
    Given I am signed in as a contributor
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "word-builder", "confirmed": true }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/engine-slugs/word-builder"
    And the response should match:
      """
      { "slug": "word-builder", "createdBy": "contributor@curiouslearning.org", "initialized": false }
      """

  Scenario: Reserving a slug requires confirming it is permanent
    Given I am signed in as an editor
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "word-builder" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Engine slugs can never be reused
    Given I am signed in as an editor
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "ftm", "confirmed": true }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario: Rejecting a malformed slug
    Given I am signed in as an editor
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "Bad Slug!", "confirmed": true }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Reserving a core slug under a three-tier engine
    Given I am signed in as a contributor
    When I POST "/api/core-slugs" with:
      """
      { "engineSlug": "crwp", "slug": "the-dog", "confirmed": true }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/core-slugs/crwp/the-dog"
    And the response should match:
      """
      { "engineSlug": "crwp", "slug": "the-dog", "createdBy": "contributor@curiouslearning.org" }
      """
    When I GET the returned location
    Then the response status should be 200
    When I GET "/api/core-slugs?engineSlug=crwp"
    Then the response should be a list of 3 items

  Scenario: Two-tier engines have no core slugs
    Given I am signed in as an editor
    When I POST "/api/core-slugs" with:
      """
      { "engineSlug": "ftm", "slug": "a-book", "confirmed": true }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"

  Scenario: Core slugs need an initialized engine
    Given I am signed in as an editor
    When I POST "/api/core-slugs" with:
      """
      { "engineSlug": "letter-trace", "slug": "a-book", "confirmed": true }
      """
    Then the response status should be 400
    And the error message should mention "not initialized"

  Scenario: Core slugs can never be reused
    Given I am signed in as an editor
    When I POST "/api/core-slugs" with:
      """
      { "engineSlug": "crwp", "slug": "the-cat", "confirmed": true }
      """
    Then the response status should be 409

  Scenario: Core slugs can be listed across engines
    Given I am signed in as a contributor
    When I GET "/api/core-slugs"
    Then the response status should be 200
    And the response should be a list of 2 items
    And every item in the response list should have "engineSlug" equal to "crwp"

  Scenario: Core slugs can be filtered by engine
    Given I am signed in as a contributor
    When I GET "/api/core-slugs?engineSlug=ftm"
    Then the response should be a list of 0 items

  Scenario: Reserved engines include the engine once initialized
    Given I am signed in as a contributor
    When I GET "/api/engine-slugs"
    Then the response list should contain an item matching:
      """
      { "slug": "letter-trace", "initialized": false, "engine": null }
      """
    When I GET "/api/engine-slugs/ftm"
    Then the response should match:
      """
      { "slug": "ftm", "initialized": true, "engine": { "slug": "ftm", "title": "Feed The Monster", "hasCoreLevel": false } }
      """

  Scenario: A reserved engine slug can be fetched
    Given I am signed in as a contributor
    When I GET "/api/engine-slugs/letter-trace"
    Then the response status should be 200
    And the response field "initialized" should equal false
    When I GET "/api/engine-slugs/not-reserved"
    Then the response status should be 404

  Scenario: The nested core-slug paths are gone
    Given I am signed in as an editor
    When I GET "/api/engine-slugs/crwp/core-slugs"
    Then the response status should be 404

  Scenario Outline: Every documented orientation is accepted and kept
    Given I am signed in as an editor
    When I send PATCH "/api/engines/crwp" with the body {"orientation": "<orientation>"}
    Then the response status should be 200
    When I GET "/api/engines/crwp"
    Then the response field "orientation" should equal "<orientation>"

    Examples:
      | orientation |
      | portrait    |
      | landscape   |
      | auto        |

  Scenario: Changing orientation of an unknown engine answers 404
    Given I am signed in as an editor
    When I send PATCH "/api/engines/nope" with the body {"orientation": "auto"}
    Then the response status should be 404

  # Spec 040 (CLT-133): an engine's gameplay data schema is the active schema version of the app linked to it.

  Scenario: An engine's gameplay data schema is the active version of its linked app, for every signed-in role
    Given I am signed in as an admin
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001" with:
      """
      { "engineSlug": "ftm" }
      """
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001/schema"
    And I remember the response field "id" as "activeVersion"
    Given I am signed in as a contributor
    When I GET "/api/engines/ftm/schema"
    Then the response status should be 200
    And the response should match:
      """
      { "engineSlug": "ftm",
        "app": { "id": "40000000-0000-4000-8000-000000000001", "name": "Feed The Monster", "schemaStatus": "current", "schemaRevision": 1, "latestSchemaRevision": 1 },
        "schema": { "appId": "40000000-0000-4000-8000-000000000001", "revision": 1, "schemaVersion": "2.1.0", "active": true } }
      """
    And the response field "schema.id" should equal "{{activeVersion}}"
    And the response field "schema.definition" should be exactly the FTM definition fixture
    And the response field "schema.compiled" should be exactly the compiled schema of the FTM definition fixture

  Scenario: An engine without a linked app has no schema yet
    Given I am signed in as an editor
    When I GET "/api/engines/crwp/schema"
    Then the response status should be 200
    And the response should match:
      """
      { "engineSlug": "crwp", "app": null, "schema": null }
      """

  Scenario: An engine linked to an app without a schema version shows the app and no schema
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Cat books", "url": "https://books.example.org/", "engineSlug": "crwp" }
      """
    And I remember the response field "id" as "cat"
    And I GET "/api/engines/crwp/schema"
    Then the response status should be 200
    And the response should match:
      """
      { "engineSlug": "crwp", "app": { "name": "Cat books", "schemaStatus": "needs-import", "schemaRevision": null, "latestSchemaRevision": null }, "schema": null }
      """
    And the response field "app" should equal { "id": "{{cat}}", "name": "Cat books", "schemaStatus": "needs-import", "schemaRevision": null, "latestSchemaRevision": null }

  Scenario: Activating another version of the linked app changes the engine's schema
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Cat books", "url": "https://books.example.org/", "engineSlug": "crwp" }
      """
    And I remember the response field "id" as "cat"
    And I POST the FTM definition with no change at "1.0.0" on no base to "/api/apps/{{cat}}/schema/versions"
    And I POST the FTM definition with a new title at "1.1.0" on base 1 to "/api/apps/{{cat}}/schema/versions"
    And I GET "/api/engines/crwp/schema"
    Then the response field "schema.revision" should equal 1
    When I POST "/api/apps/{{cat}}/schema/versions/2/activate"
    Then the response status should be 200
    When I GET "/api/engines/crwp/schema"
    Then the response should match:
      """
      { "app": { "schemaRevision": 2, "latestSchemaRevision": 2 }, "schema": { "revision": 2, "schemaVersion": "1.1.0", "active": true } }
      """

  Scenario: An unknown engine's schema is 404; anonymous callers are 401
    Given I am signed in as a contributor
    When I GET "/api/engines/nope/schema"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    Given I am not signed in
    When I GET "/api/engines/ftm/schema"
    Then the response status should be 401
