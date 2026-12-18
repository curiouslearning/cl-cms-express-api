Feature: Preview what a publish would change (spec 036, CLT-220)
  The preview generates the files from the current data like a publish, writes nothing, records nothing, and compares
  them with the live revision's stored files. Anyone signed in may ask for it. The seeded packs predate spec 028, so a
  scenario first makes a language publishable.

  Scenario: Never published: everything is added, and nothing is written or recorded (AC1, AC3, AC12 preview first time)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as a contributor
    When I GET "/api/revisions/preview"
    Then the response status should be 200
    And the response should match:
      """
      { "comparedTo": null, "anythingToPublish": true, "summary": { "languageCount": 1, "appCount": 1 },
        "changes": [{ "langCode": "es", "change": "added", "reason": null,
                      "apps": [{ "appId": "ftm::es", "change": "added" }] }] }
      """
    And there should be no revision
    And the content store should hold no v2 file

  Scenario: Publishing the same data again changes nothing (AC3, AC12 no change)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I GET "/api/revisions/preview"
    Then the response status should be 200
    And the response should match:
      """
      { "comparedTo": { "number": 1, "rollbackOf": null }, "anythingToPublish": false, "changes": [] }
      """
    And there should be no revision 2

  Scenario: A language that becomes publishable is added (AC2, AC12 each change kind)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Given the language "en" can be published with the app "ftm"
    When I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "anythingToPublish": true, "summary": { "languageCount": 2, "appCount": 2 },
        "changes": [{ "langCode": "en", "change": "added", "apps": [{ "appId": "ftm::en", "change": "added" }] }] }
      """
    And the response field "changes" should be a list of 1 item

  Scenario: A retired language is dropped as not active; with nothing left, there is nothing to publish (AC2, I6, I8)
    Given the language "en" can be published with the app "ftm"
    And the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I POST "/api/languages/en/status" with:
      """
      { "status": "retired" }
      """
    And I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "anythingToPublish": true,
        "changes": [{ "langCode": "en", "change": "dropped", "reason": "not-active", "apps": [{ "appId": "ftm::en", "change": "dropped" }] }] }
      """
    When I POST "/api/languages/es/status" with:
      """
      { "status": "retired" }
      """
    And I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "anythingToPublish": false, "summary": { "languageCount": 0, "appCount": 0 },
        "changes": [{ "langCode": "en", "reason": "not-active" }, { "langCode": "es", "reason": "not-active" }] }
      """

  Scenario: A language whose last app is switched off is dropped for having no visible app (AC2, I6)
    Given the language "en" can be published with the app "ftm"
    And the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I send PUT "/api/languages/es/apps/ftm/state" with the body { "state": "off" }
    And I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "changes": [{ "langCode": "es", "change": "dropped", "reason": "no-visible-apps" }] }
      """

  Scenario: A language whose language manifest is back in Development is dropped for that reason (#122)
    Given the language "en" can be published with the app "ftm"
    And the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Given the language manifest of "es" is in "development"
    When I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "changes": [{ "langCode": "es", "change": "dropped", "reason": "manifest-in-development" }] }
      """
    Given the language manifest of "es" is in "qa"
    When I GET "/api/revisions/preview"
    Then the response field "changes" should be a list of 0 items

  Scenario: A changed title shows the old and the new title (AC2)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I send PUT "/api/languages/es/apps/ftm/title" with the body { "title": "Alimenta al monstruo" }
    And I GET "/api/revisions/preview"
    Then the response field "changes.0.langCode" should equal "es"
    And the response field "changes.0.apps.0.titleChange.to" should equal "Alimenta al monstruo"
    And the response field "changes.0.apps.0.change" should equal "changed"

  Scenario: A new language pack version, once pinned, shows the old and the new pack with their versions (AC2, I7; #121)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Given a new version of the "ftm" language pack of "es" is uploaded, remembered as "newLang"
    And the language "es" can be published with the app "ftm"
    When I GET "/api/revisions/preview"
    Then the response field "changes" should be a list of 0 items
    When I GET "/api/game-manifests/language/es"
    And I remember the response field "id" as "es"
    And I send PUT "/api/game-manifests/{{es}}/entries/ftm/pins/lang" with the body { "itemId": "{{newLang}}" }
    And I GET "/api/revisions/preview"
    Then the response field "changes.0.apps.0.packs.0.kind" should equal "lang"
    And the response field "changes.0.apps.0.packs.0.to.version" should be one more than the response field "changes.0.apps.0.packs.0.from.version"

  Scenario: An app that is switched on but cannot be published is listed with its language and problem (AC4, I4)
    The seeded "en" is active and its "ftm" language pack predates spec 028: it is not ready and has no icon.
    Given the language "es" can be published with the app "ftm"
    And I am signed in as a contributor
    When I GET "/api/revisions/preview"
    Then the response field "problems" should include an item matching:
      """
      { "langCode": "en", "appId": "ftm::en",
        "problem": { "code": "pack-not-ready", "pack": { "id": "c0000000-0000-4000-8000-000000000012", "kind": "lang", "version": 2 } } }
      """
    And the response field "problems" should include an item matching:
      """
      { "langCode": "en", "appId": "ftm::en",
        "problem": { "code": "missing-icon", "pack": { "id": "c0000000-0000-4000-8000-000000000012", "kind": "lang", "version": 2 } } }
      """
    And no problem of the response should be for the language "es"

  Scenario: An app added to a published language is listed under it (AC2, spec 036 QA finding)
    Given the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    And I send PUT "/api/languages/en/apps/crwp:the-cat/state" with the body { "state": "off" }
    When I POST "/api/revisions"
    Then the response field "summary.appCount" should equal 1
    Given the language "en" can be published with the app "crwp:the-cat"
    When I send PUT "/api/languages/en/apps/crwp:the-cat/state" with the body { "state": "on" }
    And I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "anythingToPublish": true, "summary": { "languageCount": 1, "appCount": 2 },
        "changes": [{ "langCode": "en", "change": "changed", "reason": null, "order": null,
                      "apps": [{ "appId": "crwp:the-cat::en", "change": "added" }] }] }
      """

  Scenario: An app dropped from a published language is listed under it (AC2, spec 036 QA finding)
    Given the language "en" can be published with the app "ftm"
    And the language "en" can be published with the app "crwp:the-cat"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response field "summary.appCount" should equal 2
    When I send PUT "/api/languages/en/apps/crwp:the-cat/state" with the body { "state": "off" }
    And I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "changes": [{ "langCode": "en", "change": "changed", "order": null,
                      "apps": [{ "appId": "crwp:the-cat::en", "change": "dropped" }] }] }
      """

  Scenario: A new order of a language's apps shows the old and the new order (AC2, spec 036 QA finding)
    Given the language "en" can be published with the app "ftm"
    And the language "en" can be published with the app "crwp:the-cat"
    And I am signed in as an editor
    When I send PUT "/api/languages/en/apps/order" with the body { "appKeys": ["ftm", "crwp:the-cat"] }
    And I POST "/api/revisions"
    And I send PUT "/api/languages/en/apps/order" with the body { "appKeys": ["crwp:the-cat", "ftm"] }
    And I GET "/api/revisions/preview"
    Then the response should match:
      """
      { "changes": [{ "langCode": "en", "change": "changed", "apps": [],
                      "order": { "from": ["ftm::en", "crwp:the-cat::en"], "to": ["crwp:the-cat::en", "ftm::en"] } }] }
      """

  Scenario: An anonymous caller cannot preview
    Given I am not signed in
    When I GET "/api/revisions/preview"
    Then the response status should be 401
