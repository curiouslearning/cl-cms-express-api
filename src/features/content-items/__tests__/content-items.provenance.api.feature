Feature: Where a version came from and what its Publish was made from (Git Issue #58, R-66)
  Every version is an uploaded ZIP: not built from a snapshot. The Publish that ships it records the library snapshot
  and the review states of that moment. The seeded versions are from before this feature.

  Background:
    Given I am signed in as an editor

  Scenario: An upload says who uploaded it, when, and its checksum, by user id and role
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    Given I remember the response field "item.id" as "version"
    When I GET "/api/content-items/{{version}}/provenance"
    Then the response status should be 200
    And the response should match:
      """
      { "origin": { "kind": "upload", "snapshotId": null, "uploadedBy": { "role": "user" } }, "published": null }
      """
    And the response field "origin.sha256" should match "^[0-9a-f]{64}$"
    And the response field "origin.uploadedBy.userId" should match "^[0-9a-f-]{36}$"
    And the response should not mention "curiouslearning.org"

  Scenario: A version from before this feature has no checksum and no role, and says so
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000003/provenance"
    Then the response status should be 200
    And the response field "origin.sha256" should equal null
    And the response field "origin.uploadedBy.role" should equal null
    And the response field "published" should equal null

  Scenario: A Publish records the snapshot and the review states, which later changes do not touch
    Given the language "en" can be published with the app "ftm"
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    Then the response status should be 201
    When I POST "/api/revisions"
    Then the response status should be 201
    And the response field "warnings" should equal []
    And the response field "provenance" should be absent
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "problemFound" }
      """
    And I GET "/api/library/snapshots/latest?language=en"
    Then the response status should be 200
    Given I remember the response field "id" as "snapshot"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000012/provenance"
    Then the response status should be 200
    And the response should match:
      """
      { "published": { "revision": 1, "publishedAt": "2026-11-20T09:30:00.000Z", "rollbackOf": null, "live": true,
          "languages": [{ "langCode": "en", "apps": ["ftm::en"],
            "record": { "assetsTotal": 26,
              "reviewStates": { "notReviewed": 25, "aiChecked": 0, "nativeReviewed": 1, "problemFound": 0 } } }] } }
      """
    And the response field "published.languages.0.record.snapshotId" should be the remembered "snapshot"
    And the response field "published.languages.0.record.assets" should be a list of 26 items
    And the response field "published.languages.0.record.assets" should include an item matching:
      """
      { "key": "en.grapheme.a", "review": { "state": "nativeReviewed", "changedSince": false } }
      """
    And the response should not mention "curiouslearning.org"

  Scenario: The next Publish reuses the snapshot, and an older one can be asked for
    Given the language "en" can be published with the app "ftm"
    When I POST "/api/revisions"
    And I GET "/api/library/snapshots/latest?language=en"
    Given I remember the response field "id" as "snapshot"
    When I POST "/api/revisions"
    And I GET "/api/content-items/c0000000-0000-4000-8000-000000000012/provenance"
    Then the response field "published.revision" should equal 2
    And the response field "published.languages.0.record.snapshotId" should be the remembered "snapshot"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000012/provenance?revision=1"
    Then the response field "published.revision" should equal 1
    And the response field "published.live" should equal false
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000012/provenance?revision=3"
    Then the response status should be 404

  Scenario: An engine's version answers for every language it shipped in, and lists the assets of one asked for
    Given the language "en" can be published with the app "ftm"
    And the language "es" can be published with the app "ftm"
    When I POST "/api/revisions"
    Then the response status should be 201
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000002/provenance"
    Then the response field "published.languages" should be a list whose "langCode" values are "en, es"
    And the response field "published.languages.0.record.assets" should equal null
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000002/provenance?langCode=EN"
    Then the response field "published.languages" should be a list whose "langCode" values are "en"
    And the response field "published.languages.0.record.assets" should be a list of 26 items

  Scenario: Every staff role reads it; an unknown version, a malformed id or query, and an anonymous caller are refused
    Given I am signed in as a contributor
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000003/provenance"
    Then the response status should be 200
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000099/provenance"
    Then the response status should be 404
    When I GET "/api/content-items/not-an-id/provenance"
    Then the response status should be 400
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000003/provenance?revision=0"
    Then the response status should be 400
    Given I am not signed in
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000003/provenance"
    Then the response status should be 401

  # Decided by the owner on 2026-12-31: snapshots are kept, so a published language is retired, never deleted.
  Scenario: A published language can only be retired, even when it was emptied since
    Given the language "es" can be published with the app "ftm"
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "es", "text": "a" }
      """
    Then the response status should be 201
    Given I remember the response field "id" as "letter"
    When I POST "/api/revisions"
    Then the response status should be 201
    When I GET "/api/library/snapshots?language=es"
    Then the response field "total" should equal 1
    When I DELETE "/api/graphemes/{{letter}}"
    Then the response status should be 204
    When I GET "/api/game-manifests/language/es"
    Given I remember the response field "id" as "manifest"
    And I remember the response field "version" as "version"
    When I DELETE "/api/game-manifests/{{manifest}}/entries/ftm?expectedVersion={{version}}"
    Then the response status should be 200
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000004?force=true"
    Then the response status should be 200
    When I DELETE "/api/languages/es"
    Then the response status should be 409
    And the error message should mention "has library snapshots, which are never deleted (a Publish takes one), so it can only be retired, not deleted; retire it instead"
