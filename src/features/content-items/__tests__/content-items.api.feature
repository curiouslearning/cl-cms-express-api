Feature: Content items API
  As a CMS editor
  I want to browse uploaded content and move it between channels
  So that devices only receive vetted packs

  Scenario: Listing the inventory, newest first, with display titles
    Given I am signed in as a contributor
    When I GET "/api/content-items"
    Then the response status should be 200
    And the response should be a list of 13 items
    And the response field "0.id" should equal "c0000000-0000-4000-8000-000000000013"
    And the response list should contain an item matching:
      """
      {
        "id": "c0000000-0000-4000-8000-000000000009",
        "kind": "lang",
        "engineTitle": "Curious Reader",
        "bookSlug": "the-cat",
        "bookTitle": "The Cat",
        "langCode": "en",
        "languageDisplayName": "English",
        "status": "production"
      }
      """

  Scenario: Filtering the inventory
    Given I am signed in as a contributor
    When I GET "/api/content-items?kind=lang&status=development&engineSlug=ftm"
    Then the response status should be 200
    And the response should be a list of 3 items
    And every item in the response list should have "status" equal to "development"

  Scenario: Rejecting an unknown filter value
    Given I am signed in as a contributor
    When I GET "/api/content-items?kind=video"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Fetching a content item
    Given I am signed in as a contributor
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    And the response should match:
      """
      { "kind": "engine", "engineSlug": "ftm", "bookSlug": null, "langCode": null, "version": 1 }
      """

  Scenario: Fetching an item that does not exist
    Given I am signed in as a contributor
    When I GET "/api/content-items/c0000000-0000-4000-8000-00000000ffff"
    Then the response status should be 404

  Scenario: Content item ids must be UUIDs
    Given I am signed in as a contributor
    When I GET "/api/content-items/not-an-id"
    Then the response status should be 400

  Scenario: Editing version notes
    Given I am signed in as an editor
    When I PATCH "/api/content-items/c0000000-0000-4000-8000-000000000002" with:
      """
      { "versionNotes": "New level map and faster loading" }
      """
    Then the response status should be 200
    And the response field "versionNotes" should equal "New level map and faster loading"

  Scenario: Promoting a development version replaces the production one
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000012/promotion"
    Then the response status should be 200
    And the response should match:
      """
      {
        "item": { "id": "c0000000-0000-4000-8000-000000000012", "status": "production", "promotedBy": "editor@curiouslearning.org" },
        "replaced": { "id": "c0000000-0000-4000-8000-000000000003", "status": "development" }
      }
      """

  Scenario: Promoting an item already in production changes nothing
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000003/promotion"
    Then the response status should be 200
    And the response field "replaced" should equal null

  Scenario: Contributors cannot promote
    Given I am signed in as a contributor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000012/promotion"
    Then the response status should be 403

  Scenario: Previewing an engine demotion shows the cascade
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000007/demotion?dryRun=true"
    Then the response status should be 200
    And the response should match:
      """
      { "dryRun": true, "item": { "status": "production" } }
      """
    And the response field "cascaded" should be a list of 2 items

  Scenario: Demoting a core demotes its production language packs
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000008/demotion"
    Then the response status should be 200
    And the response should match:
      """
      { "dryRun": false, "item": { "status": "development" }, "cascaded": [{ "id": "c0000000-0000-4000-8000-000000000009", "status": "development" }] }
      """
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000009"
    Then the response field "status" should equal "development"

  Scenario: An edit token cannot promote (spec 024, CLT-182)
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000012/promotion"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000012"
    Then the response field "status" should equal "development"

  Scenario: An edit token cannot demote nor preview a demotion (spec 024, CLT-182)
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000008/demotion?dryRun=true"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000008/demotion"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000008"
    Then the response field "status" should equal "production"

  Scenario: An editor with a real session can still promote and demote (spec 024)
    Given I sign in with a session as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000012/promotion"
    Then the response status should be 200
    And the response field "item.status" should equal "production"
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000008/demotion"
    Then the response status should be 200
    And the response field "item.status" should equal "development"

  Scenario: Only production items can be demoted
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000002/demotion"
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario: Version notes are trimmed when saved
    Given I am signed in as an editor
    When I PATCH "/api/content-items/c0000000-0000-4000-8000-000000000002" with:
      """
      { "versionNotes": "   New level map   " }
      """
    Then the response status should be 200
    And the response field "versionNotes" should equal "New level map"

  Scenario Outline: Promoting or demoting an unknown item answers 404
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-0000000000ff/<action>"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

    Examples:
      | action    |
      | promotion |
      | demotion  |

  Scenario: A malformed item id is a validation error, not a server error
    Given I am signed in as an editor
    When I POST "/api/content-items/not-an-id/promotion"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: A language pack can be promoted while its book is still in development
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000011/promotion"
    Then the response status should be 200
    And the response field "item.status" should equal "production"

  Scenario: A language pack's icon is served as PNG
    Given I am signed in as a contributor
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000003/icon"
    Then the response status should be 200
    And the response header "Content-Type" should be "image/png"
    And the response header "Cache-Control" should be "private, max-age=300"

  Scenario: Items without an icon answer 404
    Given I am signed in as a contributor
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000001/icon"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: Icons need a signed-in caller
    Given I am not signed in
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000003/icon"
    Then the response status should be 401

  Scenario: Creating a preview of a language pack
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000003/previews"
    Then the response status should be 201
    And the response header "Location" should match "^/api/previews/[A-Za-z0-9_-]{43}/$"
    And the response should match:
      """
      { "title": "Feed The Monster — English", "engineTitle": "Feed The Monster", "bookSlug": null, "langCode": "en",
        "channel": "development", "orientation": "landscape", "entryQuery": "?cr_lang=en",
        "zips": [{ "name": "core", "size": 18950000 }, { "name": "lang-en", "size": 42000000 }] }
      """
    And the response field "entryUrl" should match "^/api/previews/[A-Za-z0-9_-]{43}/\?cr_lang=en$"

  Scenario: Production previews use production tiers
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000003/previews" with:
      """
      { "channel": "production" }
      """
    Then the response status should be 201
    And the response field "channel" should equal "production"
    And the response field "zips.0.size" should equal 18400000

  Scenario: A three-tier preview includes its book
    Given I am signed in as a contributor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000009/previews"
    Then the response status should be 201
    And the response should match:
      """
      { "title": "Curious Reader — The Cat — English", "bookSlug": "the-cat", "entryQuery": "?book=the-cat&lang=en",
        "zips": [{ "name": "core" }, { "name": "book-the-cat" }, { "name": "lang-en" }] }
      """

  Scenario: Only language packs can be previewed
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000001/previews"
    Then the response status should be 400
    And the error message should mention "language packs"

  Scenario: A missing tier is reported
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000011/previews" with:
      """
      { "channel": "production" }
      """
    Then the response status should be 409
    And the error message should mention "No core pack"

  Scenario: Previewing an unknown item answers 404
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-0000000000ff/previews"
    Then the response status should be 404

  Scenario Outline: A bearer token cannot create a preview (spec 083)
    Given I use a bearer "<permission>" token owned by "<owner>"
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000003/previews"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"

    Examples:
      | permission | owner                            |
      | edit       | admin@curiouslearning.org        |
      | upload     | admin@curiouslearning.org        |
      | upload     | contributor@curiouslearning.org  |

  Scenario: A contributor with a real session can still create a preview (spec 083)
    Given I sign in with a session as a contributor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000003/previews"
    Then the response status should be 201

  Scenario: The language filter ignores case
    Given I am signed in as a contributor
    When I GET "/api/content-items?langCode=EN"
    Then the response status should be 200
    And the response list should contain an item matching:
      """
      { "langCode": "en" }
      """
    And every item in the response list should have "langCode" equal to "en"

  Scenario: A version names the manifests that pin it; one nobody pins has no pinnedBy (#121 T026)
    Given I am signed in as a contributor
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000012"
    Then the response status should be 200
    And the response field "pinnedBy" should be a list of 1 item
    And the response field "pinnedBy.0.langCode" should equal "en"
    And the response field "pinnedBy.0.name" should equal "English"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000003"
    Then the response field "pinnedBy" should be absent

