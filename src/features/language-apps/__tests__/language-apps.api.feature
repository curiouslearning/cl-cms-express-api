Feature: A language's apps and their overrides through HTTP (spec 035, CLT-213)
  /api/languages/{code}/apps. In the mock data English has the apps "ftm" (saved title "Feed The Monster (English)",
  order 1) and "crwp:the-cat" (order 2); Spanish has "ftm" and a removed "crwp:old-book" whose packs are gone;
  Haitian Creole has an "ftm" override (off) but no pack. The overrides are stored by the Background, so the scenarios
  run the same on Postgres (`db:seed` loads no override).

  Background:
    Given the language app overrides of the mock data are stored

  Scenario: Anyone signed in reads a language's app list (AC1)
    Given I am signed in as a contributor
    When I GET "/api/languages/EN/apps"
    Then the response status should be 200
    And the response field "langCode" should equal "en"
    And the response field "apps" should be a list whose "appKey" values are "ftm, crwp:the-cat"
    And the response field "apps.0.title" should equal "Feed The Monster (English)"

  Scenario: Signed out, the app list is refused
    Given I am not signed in
    When I GET "/api/languages/en/apps"
    Then the response status should be 401

  Scenario: An editor hides an app; the row records who and when (AC2, AC9)
    Given I am signed in as an editor
    When I send PUT "/api/languages/en/apps/crwp:the-cat/state" with the body { "state": "off" }
    Then the response status should be 200
    And the response field "apps.1.state" should equal "off"
    And the response field "apps.1.visible" should equal false
    And the stored override "en/crwp:the-cat" should be state "off", no title, order 2, by "editor@curiouslearning.org"

  Scenario Outline: A contributor may not change apps (AC2)
    Given I am signed in as a contributor
    When I send <method> "<url>" with the body <body>
    Then the response status should be 403
    And the stored override "en/ftm" should be state "on", title "Feed The Monster (English)", order 1, by "editor@curiouslearning.org"

    Examples:
      | method | url                                 | body               |
      | PUT    | /api/languages/en/apps/ftm/state    | { "state": "off" } |
      | PUT    | /api/languages/en/apps/ftm/title    | { "title": "X" }   |
      | PUT    | /api/languages/en/apps/order        | { "appKeys": [] }  |
      | DELETE | /api/languages/en/apps/ftm/override | {}                 |

  Scenario: An upload token may not change apps (AC2)
    Given I use a bearer "upload" token owned by "editor@curiouslearning.org"
    When I send PUT "/api/languages/en/apps/ftm/state" with the body { "state": "off" }
    Then the response status should be 403

  Scenario: An edit token of an editor may change apps (the MCP tools, CLT-236)
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I send PUT "/api/languages/en/apps/ftm/state" with the body { "state": "removed" }
    Then the response status should be 200
    And the stored override "en/ftm" should be state "removed", title "Feed The Monster (English)", order 1, by "admin@curiouslearning.org"

  Scenario: A title is stored trimmed; an empty title brings the default back (AC3)
    Given I am signed in as an editor
    When I send PUT "/api/languages/en/apps/crwp%3Athe-cat/title" with the body { "title": "  The Cat Book  " }
    Then the response status should be 200
    And the response field "apps.1.title" should equal "The Cat Book"
    And the response field "apps.1.isDefaultTitle" should equal false
    When I send PUT "/api/languages/en/apps/crwp:the-cat/title" with the body { "title": "" }
    Then the response status should be 200
    And the response field "apps.1.title" should equal "The Cat"
    And the response field "apps.1.isDefaultTitle" should equal true
    And the stored override "en/crwp:the-cat" should be state "on", no title, order 2, by "editor@curiouslearning.org"

  Scenario: Setting on with no title and no order deletes the row (AC8)
    Given I am signed in as an editor
    When I send PUT "/api/languages/haitian-creole/apps/ftm/state" with the body { "state": "on" }
    Then the response status should be 200
    And there should be no stored override "haitian-creole/ftm"

  Scenario: Reset switches an app on with its default title; it keeps its place (AC5; #121 A6)
    Given I am signed in as an editor
    When I DELETE "/api/languages/en/apps/ftm/override"
    Then the response status should be 204
    And the stored override "en/ftm" should be state "on", no title, order 1, by "editor@curiouslearning.org"
    When I GET "/api/languages/en/apps"
    Then the response field "apps" should be a list whose "appKey" values are "ftm, crwp:the-cat"
    And the response field "apps.0.isDefaultTitle" should equal true

  Scenario Outline: An unknown language is not found on every route (AC6)
    Given I am signed in as an editor
    When I send <method> "<url>" with the body <body>
    Then the response status should be 404

    Examples:
      | method | url                                  | body               |
      | GET    | /api/languages/zz/apps               | {}                 |
      | PUT    | /api/languages/zz/apps/ftm/state     | { "state": "off" } |
      | PUT    | /api/languages/zz/apps/ftm/title     | { "title": "X" }   |
      | PUT    | /api/languages/zz/apps/order         | { "appKeys": [] }  |
      | DELETE | /api/languages/zz/apps/ftm/override  | {}                 |

  Scenario Outline: An app key with no app and no override is not found (AC6)
    Given I am signed in as an editor
    When I send <method> "<url>" with the body <body>
    Then the response status should be 404
    And there should be no stored override "en/letter-trace"

    Examples:
      | method | url                                          | body               |
      | PUT    | /api/languages/en/apps/letter-trace/state    | { "state": "off" } |
      | PUT    | /api/languages/en/apps/letter-trace/title    | { "title": "X" }   |
      | DELETE | /api/languages/en/apps/letter-trace/override | {}                 |

  Scenario: A removed app whose packs are gone can be set back to on (AC6)
    Given I am signed in as an editor
    When I send PUT "/api/languages/es/apps/crwp:old-book/state" with the body { "state": "on" }
    Then the response status should be 200
    And there should be no stored override "es/crwp:old-book"

  Scenario: An order is saved for the non-removed apps (AC4)
    Given I am signed in as an editor
    When I send PUT "/api/languages/en/apps/order" with the body { "appKeys": ["crwp:the-cat", "ftm"] }
    Then the response status should be 200
    And the response field "apps" should be a list whose "appKey" values are "crwp:the-cat, ftm"
    And the stored override "en/crwp:the-cat" should be state "on", no title, order 1, by "editor@curiouslearning.org"
    And the stored override "en/ftm" should be state "on", title "Feed The Monster (English)", order 2, by "editor@curiouslearning.org"

  Scenario Outline: An order that misses, repeats or invents an app is refused and nothing changes (AC4)
    Given I am signed in as an editor
    When I send PUT "/api/languages/en/apps/order" with the body { "appKeys": <keys> }
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the error message should mention "exactly once"
    And the stored override "en/ftm" should be state "on", title "Feed The Monster (English)", order 1, by "editor@curiouslearning.org"

    Examples:
      | keys                                       |
      | ["ftm"]                                    |
      | ["ftm", "crwp:the-cat", "ftm"]             |
      | ["ftm", "crwp:the-cat", "letter-trace"]    |

  Scenario Outline: Malformed input is refused before anything is looked up (AC14)
    Given I am signed in as an editor
    When I send <method> "<url>" with the body <body>
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | method | url                                      | body                              |
      | GET    | /api/languages/en_x/apps                 | {}                                |
      | PUT    | /api/languages/en/apps/FTM/state         | { "state": "off" }                |
      | PUT    | /api/languages/en/apps/ftm::en/state     | { "state": "off" }                |
      | PUT    | /api/languages/en/apps/ftm/state         | { "state": "hidden" }             |
      | PUT    | /api/languages/en/apps/ftm/state         | { "state": "off", "extra": true } |
      | PUT    | /api/languages/en/apps/ftm/title         | {}                                |
      | PUT    | /api/languages/en/apps/ftm/title         | { "title": 3 }                    |
      | PUT    | /api/languages/en/apps/order             | { "appKeys": "ftm" }              |
      | PUT    | /api/languages/en/apps/order             | { "appKeys": ["Not A Key"] }      |

  Scenario: A removed app stays removed, and an off app keeps its title and order, when new versions arrive; the pin stays where it was (AC7; #121)
    Given I am signed in as an editor
    When I send PUT "/api/languages/en/apps/ftm/state" with the body { "state": "off" }
    And I send PUT "/api/languages/en/apps/crwp:the-cat/state" with the body { "state": "removed" }
    And a new version of the "ftm" language pack of "en" is uploaded
    And a new version of the "crwp" "the-cat" language pack of "en" is uploaded
    And I GET "/api/languages/en/apps"
    Then the response status should be 200
    And the response field "apps.0.appKey" should equal "ftm"
    And the response field "apps.0.state" should equal "off"
    And the response field "apps.0.title" should equal "Feed The Monster (English)"
    And the response field "apps.0.order" should equal 1
    And the response field "apps.0.packs.1.version" should equal 2
    And the response field "apps.0.packs.1.newest.version" should equal 3
    And the response field "apps.1.state" should equal "removed"
    And the response field "apps.1.packs.2.version" should equal 2

  Scenario: Apps tab changes go to the language manifest too, one version each, by who made them (#121 Story 8, scenario 2)
    Given I am signed in as an editor
    When I send PUT "/api/languages/en/apps/crwp:the-cat/state" with the body { "state": "off" }
    And I send PUT "/api/languages/en/apps/ftm/title" with the body { "title": "Feed" }
    And I send PUT "/api/languages/en/apps/order" with the body { "appKeys": ["crwp:the-cat", "ftm"] }
    And I GET "/api/game-manifests/language/en"
    Then the response field "entries" should be a list whose "appKey" values are "crwp:the-cat, ftm"
    And the response field "entries.0.enabled" should equal false
    And the response field "entries.1.title" should equal "Feed"
    And the response field "version" should equal 4
    And the response field "updatedBy" should equal "editor@curiouslearning.org"

  Scenario: Set to removed an app leaves the manifest; switched on it comes back at the end, pinned to the newest ready versions (#121 Story 8, scenarios 3 and 4)
    Given the language "en" can be published with the app "ftm"
    And I am signed in as an editor
    When I GET "/api/game-manifests/language/en"
    And I remember the pinned "lang" version of the game "ftm" in the response as "ready"
    And I send PUT "/api/languages/en/apps/ftm/state" with the body { "state": "removed" }
    And I GET "/api/game-manifests/language/en"
    Then the response field "entries" should be a list whose "appKey" values are "crwp:the-cat"
    Given a new version of the "ftm" language pack of "en" is uploaded, its files not stored yet
    When I send PUT "/api/languages/en/apps/ftm/state" with the body { "state": "on" }
    And I GET "/api/game-manifests/language/en"
    Then the response field "entries" should be a list whose "appKey" values are "crwp:the-cat, ftm"
    And the pinned "lang" version of the game "ftm" in the response should be the remembered "ready"
    And the response field "entries.1.title" should equal "Feed The Monster (English)"
    And the response field "version" should equal 3
    And the stored override "en/ftm" should be state "on", title "Feed The Monster (English)", order 2, by "editor@curiouslearning.org"
    And the stored override "en/crwp:the-cat" should be state "on", no title, order 1, by "editor@curiouslearning.org"

  # #121 Story 8, scenario 1 (T018): the list is the language manifest. A change made on the manifest itself (not
  # through the Apps tab) shows at once; the packs are the pinned versions, each with the newest of its part.
  Scenario: The Apps tab lists the language manifest's games, pinned and newest versions, then the games not in it as removed (#121 Story 8, scenario 1)
    Given I am signed in as an editor
    And a new version of the "ftm" language pack of "en" is uploaded
    And I GET "/api/game-manifests/language/en"
    And I remember the response field "id" as "en"
    And I send PUT "/api/game-manifests/{{en}}/order" with the body { "appKeys": ["crwp:the-cat", "ftm"] }
    And I PATCH "/api/game-manifests/{{en}}/entries/ftm" with:
      """
      { "title": "Feed (from the manifest)" }
      """
    And I DELETE "/api/game-manifests/{{en}}/entries/crwp:the-cat"
    When I GET "/api/languages/en/apps"
    Then the response status should be 200
    And the response field "manifest.id" should be the remembered "en"
    And the response field "manifest.version" should equal 4
    And the response field "apps" should be a list whose "appKey" values are "ftm, crwp:the-cat"
    And the response field "apps.0.title" should equal "Feed (from the manifest)"
    And the response field "apps.1.state" should equal "removed"
    And the response field "apps.1.visible" should equal false
    And the response field "apps.0.packs.1.kind" should equal "lang"
    And the response field "apps.0.packs.1.newest.version" should be one more than the response field "apps.0.packs.1.version"
