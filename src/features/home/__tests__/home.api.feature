Feature: /api/home/summary (issue #111)
  Everyone signed in reads, in one call, what the Home page shows. It writes nothing. The numbers come from the same
  services as the languages, library, UI text, Apps tab, asset checks and Publish pages.

  Scenario: Signed out is 401
    Given I am not signed in
    When I GET "/api/home/summary"
    Then the response status should be 401

  Scenario: A contributor reads the summary of the seeded data
    The mock data's FTM and Curious Reader packs are not extracted, so their apps are switched on with problems.
    Given I am signed in as a contributor
    When I GET "/api/home/summary"
    Then the response status should be 200
    And the response should match:
      """
      {
        "counts": { "languages": { "draft": 0, "active": 5, "retired": 0 }, "appsThatCannotPublish": 5 },
        "publish": { "live": null, "running": null, "pendingError": null }
      }
      """
    And the response field "languages" should be a list whose "code" values are "en, es, fr, haitian-creole, sw"
    And the response field "attention.appProblems" should include an item matching:
      """
      { "langCode": "es", "appId": "ftm::es", "title": "Feed The Monster" }
      """
    And the response field "languages.0" should equal { "code": "en", "displayName": "English", "status": "active", "library": { "items": 52, "missingAudio": 52 }, "uiText": null, "apps": { "published": 0, "total": 2 }, "checks": { "complete": 0, "warnings": 0, "blocking": 0, "noRequirements": 0, "checkFailed": 0 }, "failed": [] }
    And the response field "languages.1.uiText" should equal { "total": 0, "approved": 0, "draft": 0, "missing": 0, "outOfDate": 0 }
    And the response field "attention.uiText" should be a list of 0 items

  Scenario: An upload token reads it too
    Given I use a bearer "upload" token owned by "contributor@curiouslearning.org"
    When I GET "/api/home/summary"
    Then the response status should be 200

  Scenario: After a publish: the live revision, who published it and the apps it published
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I am signed in as a contributor
    And I GET "/api/home/summary"
    Then the response status should be 200
    And the response should match:
      """
      {
        "publish": {
          "live": { "number": 1, "publishedAt": "2026-11-20T09:30:00.000Z", "publishedBy": "editor@curiouslearning.org",
                    "rollbackOf": null, "summary": { "languageCount": 1, "appCount": 1 } },
          "running": null,
          "pending": { "comparedTo": { "number": 1, "rollbackOf": null }, "anythingToPublish": false, "changes": [] },
          "pendingError": null
        }
      }
      """
    And the response field "languages.1.apps" should equal { "published": 1, "total": 1 }
    And the response field "languages.1.checks" should equal { "complete": 0, "warnings": 0, "blocking": 1, "noRequirements": 0, "checkFailed": 0 }
    And the response field "attention.shortChecks" should equal [{ "langCode": "es", "appId": "ftm::es", "title": "Feed The Monster", "status": "blocking", "message": null }]

  Scenario: An English UI text string is missing in every other language until it is translated
    Given I am signed in as an editor
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "en", "uiKey": "common.ok", "text": "OK" }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.ok", "text": "D'accord" }
      """
    And I GET "/api/home/summary"
    Then the response status should be 200
    And the response field "counts.uiTextNotApproved" should equal 4
    And the response field "attention.uiText" should be a list whose "langCode" values are "es, haitian-creole, sw"
    And the response field "languages.2.uiText" should equal { "total": 1, "approved": 0, "draft": 1, "missing": 0, "outOfDate": 0 }

  Scenario: A running publish is on the publish card
    Given a publish started by "admin@curiouslearning.org" is running
    And I am signed in as a contributor
    When I GET "/api/home/summary"
    Then the response field "publish.running.startedBy" should equal "admin@curiouslearning.org"
    And the response field "publish.running.number" should equal 1

  Scenario: A retired language is counted and leaves the readiness table
    Given I am signed in as an editor
    When I POST "/api/languages/haitian-creole/status" with:
      """
      { "status": "retired" }
      """
    And I GET "/api/home/summary"
    Then the response status should be 200
    And the response field "counts.languages" should equal { "draft": 0, "active": 4, "retired": 1 }
    And the response field "languages" should be a list whose "code" values are "en, es, fr, sw"

  Scenario: A new language is in setup: counted as draft, with its own row and nothing to publish
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    And I GET "/api/home/summary"
    Then the response status should be 200
    And the response field "counts.languages" should equal { "draft": 1, "active": 5, "retired": 0 }
    And the response field "languages" should be a list whose "code" values are "en, es, fr, haitian-creole, pt, sw"
    And the response field "languages.4" should equal { "code": "pt", "displayName": "Portuguese", "status": "draft", "library": { "items": 0, "missingAudio": 0 }, "uiText": { "total": 0, "approved": 0, "draft": 0, "missing": 0, "outOfDate": 0 }, "apps": { "published": 0, "total": 0 }, "checks": { "complete": 0, "warnings": 0, "blocking": 0, "noRequirements": 0, "checkFailed": 0 }, "failed": [] }
    And the response field "attention.appProblems" should be a list whose "langCode" values are "en, en, es, fr, sw"

  Scenario: A language whose library cannot be listed: its checks fail, the page is still answered
    Given the library of "fr" fails to list its assets
    And I am signed in as a contributor
    When I GET "/api/home/summary"
    Then the response status should be 200
    And the response field "languages.2.code" should equal "fr"
    And the response field "languages.2.failed" should equal ["checks"]
    And the response field "languages.1.failed" should equal []

  Scenario: A language whose library summary cannot be read is answered without its library
    Given the library snapshots of "fr" fail to load
    And I am signed in as a contributor
    When I GET "/api/home/summary"
    Then the response status should be 200
    And the response field "languages.2.library" should equal null
    And the response field "languages.2.failed" should equal ["library"]
