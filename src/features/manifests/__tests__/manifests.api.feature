Feature: Manifests API
  As a CMS editor
  I want to curate manifests of content entries
  So that each language (and each study) ships the right games

  Scenario: Listing manifest summaries
    Given I am signed in as a contributor
    When I GET "/api/manifests"
    Then the response status should be 200
    And the response should be a list of 4 items
    And the response list should contain an item matching:
      """
      { "name": "English", "type": "language", "langCode": "en", "entryCount": 2, "brokenEntryCount": 0, "devOnly": false, "protected": false }
      """
    And the response list should contain an item matching:
      """
      { "name": "all-development", "type": "other", "devOnly": true, "protected": true, "devEntryCount": 4 }
      """

  Scenario: Fetching a manifest resolves its entries against the inventory
    Given I am signed in as a contributor
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000002"
    Then the response status should be 200
    And the response should match:
      """
      {
        "name": "English",
        "resolved": [
          { "valid": true, "development": false, "title": "Feed The Monster — English", "packs": [{ "name": "core" }, { "name": "lang-en", "version": 1 }] },
          { "valid": true, "title": "The Cat (English)", "packs": [{ "name": "core" }, { "name": "book-the-cat" }, { "name": "lang-en" }] }
        ]
      }
      """

  Scenario: Broken entries are reported, not hidden
    Given I am signed in as a contributor
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000004"
    Then the response status should be 200
    And the response field "brokenEntryCount" should equal 1
    And the response field "resolved.0.valid" should equal true
    And the response field "resolved.0.packs.1.version" should equal 1
    And the response field "resolved.1.valid" should equal false
    And the response field "resolved.1.problems.0" should equal "Unknown engine \"letter-trace\""

  Scenario: Fetching a manifest that does not exist
    Given I am signed in as a contributor
    When I GET "/api/manifests/a0000000-0000-4000-8000-00000000ffff"
    Then the response status should be 404

  Scenario: Creating a language manifest
    Given I am signed in as an editor
    When I POST "/api/manifests" with:
      """
      { "type": "language", "name": "French", "langCode": "fr", "entries": [{ "engineSlug": "ftm", "langCode": "fr", "channel": "development" }] }
      """
    Then the response status should be 201
    And the response should match:
      """
      { "name": "French", "langCode": "fr", "updatedBy": "editor@curiouslearning.org", "entryCount": 1, "devEntryCount": 1 }
      """
    When I GET the returned location
    Then the response status should be 200

  Scenario: Only one language manifest per language
    Given I am signed in as an editor
    When I POST "/api/manifests" with:
      """
      { "type": "language", "name": "English 2", "langCode": "en" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario: A language manifest only lists its own language
    Given I am signed in as an editor
    When I POST "/api/manifests" with:
      """
      { "type": "language", "name": "Swahili", "langCode": "sw", "entries": [{ "engineSlug": "ftm", "langCode": "en" }] }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"

  Scenario: Language manifests need a language
    Given I am signed in as an editor
    When I POST "/api/manifests" with:
      """
      { "type": "language", "name": "Mystery" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Contributors cannot create manifests
    Given I am signed in as a contributor
    When I POST "/api/manifests" with:
      """
      { "type": "other", "name": "Test run" }
      """
    Then the response status should be 403

  Scenario: A retired language takes no new language manifest
    Given I am signed in as an editor
    When I POST "/api/languages/fr/status" with:
      """
      { "status": "retired" }
      """
    And I POST "/api/manifests" with:
      """
      { "type": "language", "name": "French", "langCode": "fr", "entries": [] }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"
    And the error message should mention "is retired"

  Scenario: A manifest cannot be pointed at a retired language, but one already on it is still editable
    Given I am signed in as an editor
    When I POST "/api/languages/fr/status" with:
      """
      { "status": "retired" }
      """
    And I PATCH "/api/manifests/a0000000-0000-4000-8000-000000000003" with:
      """
      { "langCode": "fr", "entries": [] }
      """
    Then the response status should be 409
    And the error message should mention "is retired"
    When I POST "/api/languages/es/status" with:
      """
      { "status": "retired" }
      """
    And I PATCH "/api/manifests/a0000000-0000-4000-8000-000000000003" with:
      """
      { "displayName": "Spanish (retired language)" }
      """
    Then the response status should be 200
    When I POST "/api/languages/es/status" with:
      """
      { "status": "active" }
      """
    And I POST "/api/manifests" with:
      """
      { "type": "other", "name": "Retired-language free study", "entries": [] }
      """
    Then the response status should be 201

  Scenario: Draft and unknown languages behave as before
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    And I POST "/api/manifests" with:
      """
      { "type": "language", "name": "German", "langCode": "de", "entries": [] }
      """
    Then the response status should be 201

  Scenario: Editing a manifest
    Given I am signed in as an editor
    When I PATCH "/api/manifests/a0000000-0000-4000-8000-000000000003" with:
      """
      { "displayName": "Spanish (LatAm)", "enabled": false }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "displayName": "Spanish (LatAm)", "enabled": false, "langCode": "es", "updatedBy": "editor@curiouslearning.org" }
      """

  Scenario: The all-development manifest is protected
    Given I am signed in as an admin
    When I PATCH "/api/manifests/a0000000-0000-4000-8000-000000000001" with:
      """
      { "name": "renamed" }
      """
    Then the response status should be 409
    When I DELETE "/api/manifests/a0000000-0000-4000-8000-000000000001"
    Then the response status should be 409

  Scenario: Deleting a manifest repoints users who auto-add to it
    Given I am signed in as an admin
    When I DELETE "/api/manifests/a0000000-0000-4000-8000-000000000004"
    Then the response status should be 204
    When I GET "/api/users/contributor@curiouslearning.org"
    Then the response field "autoAddManifest" should equal "a0000000-0000-4000-8000-000000000001"

  Scenario: Validating unsaved entries without saving them
    Given I am signed in as a contributor
    When I POST "/api/manifests/validation" with:
      """
      {
        "entries": [
          { "engineSlug": "ftm", "langCode": "es" },
          { "engineSlug": "ftm", "langCode": "de" },
          { "engineSlug": "ftm", "langCode": "fr", "channel": "production", "pinnedVersion": 2 },
          { "engineSlug": "crwp", "langCode": "en" }
        ]
      }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "brokenCount": 3, "devCount": 0 }
      """
    And the response field "resolved.1.problems" should equal ["Unknown language \"de\"", "No language pack on the production channel"]
    And the response field "resolved.2.problems" should equal ["Pinned language pack v2 is development, not eligible for the production channel"]
    And the response field "resolved.3.problems" should equal ["Engine has a core level but the entry has no bookSlug", "No language pack on the production channel"]

  Scenario: Summaries include the public URL of the published manifest
    Given I am signed in as a contributor
    When I GET "/api/manifests"
    Then the response list should contain an item matching:
      """
      { "name": "English", "publicUrl": "https://public-bucket.mock.invalid/static/manifests/a0000000-0000-4000-8000-000000000002.json" }
      """
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000003"
    Then the response field "publicUrl" should equal "https://public-bucket.mock.invalid/static/manifests/a0000000-0000-4000-8000-000000000003.json"

  Scenario: Absent values are null
    Given I am signed in as a contributor
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000001"
    Then the response field "langCode" should equal null
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000002"
    Then the response field "entries.0.bookSlug" should equal null
    And the response field "resolved.0.entry.bookSlug" should equal null
    And the response field "entries.1.bookSlug" should equal "the-cat"

  Scenario: Requests may use null or an empty string for absent values
    Given I am signed in as an editor
    When I POST "/api/manifests" with:
      """
      { "type": "other", "name": "Classroom trial", "langCode": null,
        "entries": [{ "engineSlug": "ftm", "bookSlug": null, "langCode": "en", "userType": "" },
                    { "engineSlug": "ftm", "bookSlug": "", "langCode": "es" }] }
      """
    Then the response status should be 201
    And the response field "langCode" should equal null
    And the response field "entries.0.bookSlug" should equal null
    And the response field "entries.0.userType" should equal null
    And the response field "entries.1.bookSlug" should equal null
    And the response field "resolved.0.valid" should equal true

  Scenario: Any non-empty user type text is accepted
    Given I am signed in as an editor
    When I POST "/api/manifests/validation" with:
      """
      { "entries": [{ "engineSlug": "ftm", "langCode": "en", "userType": "teacher" }] }
      """
    Then the response status should be 200
    And the response field "resolved.0.entry.userType" should equal "teacher"

  Scenario: Demoting a tile's pack adds the tile to all-development
    Given I am signed in as an editor
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000001"
    Then the response field "entries" should not contain a tile "crwp" "the-cat" "en"
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000009/demotion"
    And I GET "/api/manifests/a0000000-0000-4000-8000-000000000001"
    Then the response field "entries" should contain a tile "crwp" "the-cat" "en"

  Scenario: Promoting the last development pack of a tile removes it from all-development
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000009/demotion"
    And I POST "/api/content-items/c0000000-0000-4000-8000-000000000009/promotion"
    And I GET "/api/manifests/a0000000-0000-4000-8000-000000000001"
    Then the response field "entries" should not contain a tile "crwp" "the-cat" "en"
    And the response field "updatedBy" should equal "system"
