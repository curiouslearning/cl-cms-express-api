Feature: Deleting one pack version (spec 035, CLT-213 AC10-AC12)
  DELETE /api/content-items/{id}. In the mock data the Feed The Monster English pack has versions 1
  (c0000000-0000-4000-8000-000000000003) and 2 (c0000000-0000-4000-8000-000000000012); French has versions 1
  (…005) and 2 (…006). "Public files" are the version's pack folder and icon in the content bucket; "stored files" its
  private ZIP and icon. A revision uses a version when one of its language files lists it. Since #121 each language
  manifest pins the versions it ships: the start pins English 2 (…012) and French 2 (…006), and a pinned version
  cannot be deleted, forced or not (409 `VERSION_IS_PINNED`, checked before `VERSION_IS_LIVE`).

  Scenario: A version no revision uses is deleted with all its files (AC10)
    Given I am signed in as an editor
    And the content store holds the public files of content item "c0000000-0000-4000-8000-000000000005"
    And I note the stored files of content item "c0000000-0000-4000-8000-000000000005"
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 204
    And the response body should be empty
    And the noted stored files should be gone
    And the public files of content item "c0000000-0000-4000-8000-000000000005" should be gone
    And content item "c0000000-0000-4000-8000-000000000005" should not be a pending pack deletion
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 404

  Scenario: A pinned version is not deleted, forced or not, and the answer names the manifests that pin it (#121 Story 6, scenario 1)
    Given the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    And I POST "/api/revisions"
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000012?force=true"
    Then the response status should be 409
    And the error code should be "VERSION_IS_PINNED"
    And the response field "error.details.manifests" should be a list of 1 item
    And the response field "error.details.manifests.0.langCode" should equal "en"
    And the response field "error.details.manifests.0.name" should equal "English"
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000006"
    Then the response status should be 409
    And the error code should be "VERSION_IS_PINNED"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000012"
    Then the response status should be 200

  Scenario: A version the live revision uses is not deleted without force (AC11)
    Given the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    And I POST "/api/revisions"
    And a new version of the "ftm" language pack of "en" is uploaded, remembered as "newLang"
    And I GET "/api/game-manifests/language/en"
    And I remember the response field "id" as "en"
    And I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/lang" with the body { "itemId": "{{newLang}}" }
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000012"
    Then the response status should be 409
    And the error code should be "VERSION_IS_LIVE"
    And the response field "error.details.liveRevision" should equal 1
    And the error message should mention "force=true"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000012"
    Then the response status should be 200
    And the content store should still hold "static/packs/c0000000-0000-4000-8000-000000000012/manifest.json"

  Scenario: With force, a live version's row and stored files go, its public files stay, and the answer says to publish (AC11, AC12)
    Given the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    And I POST "/api/revisions"
    And a new version of the "ftm" language pack of "en" is uploaded, remembered as "newLang"
    And I GET "/api/game-manifests/language/en"
    And I remember the response field "id" as "en"
    And I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/lang" with the body { "itemId": "{{newLang}}" }
    And I note the stored files of content item "c0000000-0000-4000-8000-000000000012"
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000012?force=true"
    Then the response status should be 200
    And the response field "item.id" should equal "c0000000-0000-4000-8000-000000000012"
    And the response field "publicFilesKept" should equal true
    And the response field "message" should match "Publish again"
    And the noted stored files should be gone
    And the content store should still hold "static/packs/c0000000-0000-4000-8000-000000000012/manifest.json"
    And the content store should still hold "static/icons/c0000000-0000-4000-8000-000000000012.png"
    And content item "c0000000-0000-4000-8000-000000000012" should be a pending pack deletion by "editor@curiouslearning.org"
    When I GET "/api/languages/en/apps"
    Then the response field "apps.0.appKey" should equal "ftm"
    And the response field "apps.0.packs.1.id" should be the remembered "newLang"

  Scenario: A version only an older recent revision uses is deleted, and its public files are kept (AC11)
    Given the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    And I POST "/api/revisions"
    And a new version of the "ftm" language pack of "en" is uploaded, remembered as "newLang"
    And the language "en" can be published with the app "ftm"
    And I GET "/api/game-manifests/language/en"
    And I remember the response field "id" as "en"
    And I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/lang" with the body { "itemId": "{{newLang}}" }
    And I POST "/api/revisions"
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000012"
    Then the response status should be 204
    And the content store should still hold "static/packs/c0000000-0000-4000-8000-000000000012/manifest.json"
    And content item "c0000000-0000-4000-8000-000000000012" should be a pending pack deletion by "editor@curiouslearning.org"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000012"
    Then the response status should be 404

  Scenario: Deleting a version no manifest pins leaves the app list on the pinned version (AC12; #121)
    Given I am signed in as an editor
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 204
    When I GET "/api/languages/fr/apps"
    Then the response field "apps.0.packs.1.id" should equal "c0000000-0000-4000-8000-000000000006"

  Scenario: A contributor may not delete a version (AC10)
    Given I am signed in as a contributor
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 403
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 200

  Scenario: An unknown version is not found
    Given I am signed in as an editor
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404

  Scenario Outline: Malformed input is refused (AC14)
    Given I am signed in as an editor
    When I DELETE "<url>"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | url                                                                |
      | /api/content-items/not-a-uuid                                      |
      | /api/content-items/c0000000-0000-4000-8000-000000000005?force=yes  |

  Scenario Outline: A bearer token cannot delete a version, forced or not (spec 083)
    Given I use a bearer "<permission>" token owned by "admin@curiouslearning.org"
    When I DELETE "<url>"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 200

    Examples:
      | permission | url                                                                 |
      | edit       | /api/content-items/c0000000-0000-4000-8000-000000000005             |
      | edit       | /api/content-items/c0000000-0000-4000-8000-000000000005?force=true  |
      | upload     | /api/content-items/c0000000-0000-4000-8000-000000000005             |

  Scenario: A bearer token gets the session refusal before any lookup, even for an unknown version (spec 083)
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-0000000000ff"
    Then the response status should be 403
    And the error message should mention "requires a signed-in session"

  Scenario: An editor with a real session can still delete a version (spec 083)
    Given I sign in with a session as an editor
    When I DELETE "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 204
