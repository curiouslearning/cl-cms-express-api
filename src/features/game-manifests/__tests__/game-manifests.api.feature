Feature: Manifests through HTTP (#121)
  /api/game-manifests. The start-up step gives every language its language manifest from its app list, so on the mock
  data and on the seeded Postgres database alike English lists "ftm" and "crwp:the-cat". No scenario here stores the
  mock overrides, so both data sources start from the same lists.

  Scenario: After the start-up every language has its language manifest, with its app list's games (Story 1)
    Given I am signed in as a contributor
    When I GET "/api/game-manifests"
    Then the response status should be 200
    And the response field "items" should be a list whose "langCode" values are "en, es, fr, haitian-creole, sw"
    And every item of the response field "items" should have a "purpose" matching "^language$"
    And every item of the response field "items" should have a "createdBy" matching "^system$"
    When I GET "/api/game-manifests/language/EN"
    Then the response status should be 200
    And the response should match:
      """
      { "purpose": "language", "langCode": "en", "name": "English", "version": 1, "createdBy": "system", "updatedBy": "system" }
      """
    And the response field "entries" should be a list whose "appKey" values are "ftm, crwp:the-cat"
    And the response field "entries" should be a list whose "position" values are "1, 2"

  Scenario: The start-up publishes nothing (Story 1, scenario 3)
    Given I am signed in as an editor
    When I GET "/api/game-manifests"
    Then the response status should be 200
    And there should be no revision

  Scenario: A manifest is read by its id; the list filters by language and purpose
    Given I am signed in as a contributor
    When I GET "/api/game-manifests?language=sw"
    Then the response field "items" should be a list whose "langCode" values are "sw"
    And I remember the response field "items.0.id" as "sw"
    When I GET "/api/game-manifests/{{sw}}"
    Then the response status should be 200
    And the response field "id" should be the remembered "sw"
    And the response field "langCode" should equal "sw"
    When I GET "/api/game-manifests?purpose=study"
    Then the response field "items" should be a list whose "id" values are ""
    When I GET "/api/game-manifests?language=sw&purpose=language"
    Then the response field "items" should be a list whose "langCode" values are "sw"

  Scenario: Every manifest shows its state; the start-up's are in Production, a new one in Development (#122)
    Given I am signed in as an editor
    When I GET "/api/game-manifests?state=production"
    Then the response status should be 200
    And the response field "items" should be a list whose "langCode" values are "en, es, fr, haitian-creole, sw"
    And every item of the response field "items" should have a "state" matching "^production$"
    When I POST "/api/game-manifests" with:
      """
      { "purpose": "study", "langCode": "sw", "name": "Reading study" }
      """
    Then the response status should be 201
    And the response field "state" should equal "development"
    When I GET "/api/game-manifests?state=development"
    Then the response field "items" should be a list whose "name" values are "Reading study"
    When I GET "/api/game-manifests?state=qa&language=sw"
    Then the response field "items" should be a list whose "id" values are ""
    When I GET "/api/game-manifests/language/sw"
    Then the response field "state" should equal "production"

  Scenario: A token reads manifests too
    Given I use a bearer "upload" token owned by "contributor@curiouslearning.org"
    When I GET "/api/game-manifests/language/en"
    Then the response status should be 200
    And the response field "langCode" should equal "en"

  Scenario Outline: Unknown manifests and languages are not found; bad ids and filters are refused
    Given I am signed in as a contributor
    When I GET "<url>"
    Then the response status should be <status>

    Examples:
      | url                                                        | status |
      | /api/game-manifests/0b5f7a8e-1c2d-4e3f-9a0b-1c2d3e4f5a6b   | 404    |
      | /api/game-manifests/language/zz                            | 404    |
      | /api/game-manifests/not-a-uuid                             | 400    |
      | /api/game-manifests/language/Not%20A%20Code                | 400    |
      | /api/game-manifests?purpose=fun                            | 400    |
      | /api/game-manifests?state=live                             | 400    |
      | /api/game-manifests/language/en?include=everything         | 400    |

  Scenario: Signed out, manifests are refused
    Given I am not signed in
    When I GET "/api/game-manifests"
    Then the response status should be 401

  Scenario: An editor creates a study manifest, renames it and deletes it (Story 3, scenarios 1 and 7)
    Given I am signed in as an editor
    When I POST "/api/game-manifests" with:
      """
      { "purpose": "study", "langCode": "sw", "name": " Reading study ", "description": "Pilot in Kenya" }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/game-manifests/[0-9a-f-]{36}$"
    And the response should match:
      """
      { "purpose": "study", "langCode": "sw", "name": "Reading study", "description": "Pilot in Kenya", "version": 1,
        "entries": [], "createdBy": "editor@curiouslearning.org", "updatedBy": "editor@curiouslearning.org" }
      """
    And I remember the response field "id" as "study"
    When I send PATCH "/api/game-manifests/{{study}}" with the body { "name": "Reading study 2", "expectedVersion": 1 }
    Then the response status should be 200
    And the response field "version" should equal 2
    When I send PATCH "/api/game-manifests/{{study}}" with the body { "description": "Old", "expectedVersion": 1 }
    Then the response status should be 409
    And the error code should be "MANIFEST_CHANGED"
    And the response field "error.details.version" should equal 2
    When I DELETE "/api/game-manifests/{{study}}?expectedVersion=1"
    Then the response status should be 409
    And the error code should be "MANIFEST_CHANGED"
    When I DELETE "/api/game-manifests/{{study}}?expectedVersion=2"
    Then the response status should be 204
    When I GET "/api/game-manifests/{{study}}"
    Then the response status should be 404

  Scenario: The language manifest cannot be deleted; a second one, a retired language and an unknown one are refused
    Given I am signed in as an admin
    When I GET "/api/game-manifests/language/sw"
    And I remember the response field "id" as "sw"
    And I DELETE "/api/game-manifests/{{sw}}"
    Then the response status should be 409
    And the error code should be "LANGUAGE_MANIFEST"
    When I send POST "/api/game-manifests" with the body { "purpose": "language", "langCode": "sw", "name": "Second" }
    Then the response status should be 422
    And the error code should be "LANGUAGE_PURPOSE"
    When I send POST "/api/game-manifests" with the body { "purpose": "study", "langCode": "zz", "name": "X" }
    Then the response status should be 404
    When I send POST "/api/languages/sw/status" with the body { "status": "retired" }
    And I send POST "/api/game-manifests" with the body { "purpose": "study", "langCode": "sw", "name": "X" }
    Then the response status should be 409
    And the error code should be "LANGUAGE_RETIRED"

  Scenario Outline: Manifest bodies are checked
    Given I am signed in as an editor
    When I send POST "/api/game-manifests" with the body <body>
    Then the response status should be 400

    Examples:
      | body                                                                        |
      | { "purpose": "study", "langCode": "sw", "name": "   " }                     |
      | { "purpose": "fun", "langCode": "sw", "name": "X" }                         |
      | { "purpose": "study", "langCode": "sw", "name": "X", "extra": 1 }           |
      | { "purpose": "study", "langCode": "sw", "name": "X", "description": 5 }     |

  Scenario: Contributors and upload tokens cannot change manifests
    Given I am signed in as a contributor
    When I send POST "/api/game-manifests" with the body { "purpose": "study", "langCode": "sw", "name": "X" }
    Then the response status should be 403
    Given I use a bearer "upload" token owned by "contributor@curiouslearning.org"
    When I send POST "/api/game-manifests" with the body { "purpose": "study", "langCode": "sw", "name": "X" }
    Then the response status should be 403
    When I GET "/api/game-manifests?purpose=study"
    Then the response field "items" should be a list whose "id" values are ""

  Scenario: An edit token of an editor changes manifests and their games, as the editor would (today's rule; #121 review)
    Given the language "en" can be published with the app "ftm"
    And I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I send POST "/api/game-manifests" with the body { "purpose": "study", "langCode": "en", "name": "Token study" }
    Then the response status should be 201
    And the response field "createdBy" should equal "editor@curiouslearning.org"
    And I remember the response field "id" as "study"
    When I send PATCH "/api/game-manifests/{{study}}" with the body { "name": "Token study 2", "expectedVersion": 1 }
    Then the response status should be 200
    When I send POST "/api/game-manifests/{{study}}/entries" with the body { "appKey": "ftm" }
    Then the response status should be 201
    And I remember the response field "entries.0.packs.1.pinned.id" as "pin"
    When I send PATCH "/api/game-manifests/{{study}}/entries/ftm" with the body { "enabled": false }
    Then the response status should be 200
    When I send PUT "/api/game-manifests/{{study}}/entries/ftm/pins/lang" with the body { "itemId": "{{pin}}" }
    Then the response status should be 200
    When I send PUT "/api/game-manifests/{{study}}/order" with the body { "appKeys": ["ftm"] }
    Then the response status should be 200
    When I DELETE "/api/game-manifests/{{study}}/entries/ftm"
    Then the response status should be 200
    And the response field "version" should equal 5
    And the response field "updatedBy" should equal "editor@curiouslearning.org"
    When I DELETE "/api/game-manifests/{{study}}"
    Then the response status should be 204

  Scenario: An editor adds, retitles, switches off, reorders and removes games, each change a new version (Stories 3 and 4)
    Given I am signed in as an editor
    And the language "en" can be published with the app "ftm"
    And the language "en" can be published with the app "crwp:the-cat"
    When I send POST "/api/game-manifests" with the body { "purpose": "pilot", "langCode": "en", "name": "Pilot" }
    And I remember the response field "id" as "pilot"
    Then the response field "available" should be a list whose "appKey" values are "ftm, crwp:the-cat"
    When I send POST "/api/game-manifests/{{pilot}}/entries" with the body { "appKey": "ftm", "expectedVersion": 1 }
    Then the response status should be 201
    And the response header "Location" should match "^/api/game-manifests/[0-9a-f-]{36}/entries/ftm$"
    And the response field "version" should equal 2
    And the response field "entries" should be a list whose "appKey" values are "ftm"
    And the response field "entries.0.enabled" should equal true
    When I send POST "/api/game-manifests/{{pilot}}/entries" with the body { "appKey": "crwp:the-cat" }
    Then the response status should be 201
    When I send POST "/api/game-manifests/{{pilot}}/entries" with the body { "appKey": "ftm" }
    Then the response status should be 409
    And the error code should be "ENTRY_EXISTS"
    When I send PATCH "/api/game-manifests/{{pilot}}/entries/crwp:the-cat" with the body { "title": "The Cat (pilot)", "enabled": false, "expectedVersion": 3 }
    Then the response status should be 200
    And the response field "version" should equal 4
    And the response field "entries.1.title" should equal "The Cat (pilot)"
    And the response field "entries.1.visible" should equal false
    When I send PUT "/api/game-manifests/{{pilot}}/order" with the body { "appKeys": ["crwp:the-cat", "ftm"], "expectedVersion": 4 }
    Then the response status should be 200
    And the response field "entries" should be a list whose "appKey" values are "crwp:the-cat, ftm"
    And the response field "version" should equal 5
    When I send PUT "/api/game-manifests/{{pilot}}/order" with the body { "appKeys": ["ftm"] }
    Then the response status should be 400
    When I DELETE "/api/game-manifests/{{pilot}}/entries/crwp:the-cat?expectedVersion=4"
    Then the response status should be 409
    And the error code should be "MANIFEST_CHANGED"
    When I DELETE "/api/game-manifests/{{pilot}}/entries/crwp:the-cat?expectedVersion=5"
    Then the response status should be 200
    And the response field "version" should equal 6
    And the response field "entries" should be a list whose "position" values are "1"
    And the response field "available" should be a list whose "appKey" values are "crwp:the-cat"
    When I DELETE "/api/game-manifests/{{pilot}}/entries/crwp:the-cat"
    Then the response status should be 404

  Scenario: A pin moves to a newer version and back; only that manifest changes (Story 5, scenarios 1 to 3)
    Given I am signed in as an editor
    And the language "en" can be published with the app "ftm"
    When I GET "/api/game-manifests/language/en"
    And I remember the response field "id" as "en"
    And I remember the response field "entries.0.packs.1.pinned.id" as "old"
    Given a new version of the "ftm" language pack of "en" is uploaded
    When I GET "/api/game-manifests/{{en}}"
    Then the response field "entries.0.packs.1.pinned.id" should be the remembered "old"
    And the response field "entries.0.packs.1.newerAvailable" should equal true
    And I remember the response field "entries.0.packs.1.newest.id" as "new"
    When I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/lang" with the body { "itemId": "{{new}}", "expectedVersion": 1 }
    Then the response status should be 200
    And the response field "version" should equal 2
    And the response field "entries.0.packs.1.pinned.id" should be the remembered "new"
    And the response field "entries.0.packs.1.newerAvailable" should equal false
    And the response field "updatedBy" should equal "editor@curiouslearning.org"
    When I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/lang" with the body { "itemId": "{{old}}" }
    Then the response status should be 200
    And the response field "entries.0.packs.1.pinned.id" should be the remembered "old"
    And the response field "version" should equal 3
    When I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/core" with the body { "itemId": "{{old}}" }
    Then the response status should be 400
    When I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/engine" with the body { "itemId": "{{old}}" }
    Then the response status should be 422
    And the error code should be "PIN_WRONG_SLOT"
    When I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/lang" with the body { "itemId": "no-such-version" }
    Then the response status should be 422
    And the error code should be "UNKNOWN_VERSION"
    When I send PUT "/api/game-manifests/{{en}}/entries/ftm/pins/icon" with the body { "itemId": "{{old}}" }
    Then the response status should be 400

  Scenario: A game without a ready language pack cannot be added
    Given I am signed in as an editor
    When I send POST "/api/game-manifests" with the body { "purpose": "study", "langCode": "en", "name": "Study" }
    And I remember the response field "id" as "study"
    And I send POST "/api/game-manifests/{{study}}/entries" with the body { "appKey": "letter-trace" }
    Then the response status should be 422
    And the error code should be "NO_LANGUAGE_PACK"

  Scenario: Contributors cannot change games
    Given I am signed in as a contributor
    When I GET "/api/game-manifests/language/en"
    And I remember the response field "id" as "en"
    And I send PATCH "/api/game-manifests/{{en}}/entries/ftm" with the body { "enabled": false }
    Then the response status should be 403
    When I send PUT "/api/game-manifests/{{en}}/order" with the body { "appKeys": ["ftm", "crwp:the-cat"] }
    Then the response status should be 403

  Scenario: include=checks adds each game's asset check (Story 6, scenario 4)
    Given I am signed in as a contributor
    When I GET "/api/game-manifests/language/en?include=checks"
    Then the response status should be 200
    And the response field "entries.0.check.status" should match "^(complete|warnings|blocking|no-requirements|check-failed)$"
    And the response field "entries.1.check.status" should match "^(complete|warnings|blocking|no-requirements|check-failed)$"
    When I GET "/api/game-manifests/language/en"
    Then the response field "entries.0.check" should be absent
