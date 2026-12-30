Feature: Languages API
  As a CMS editor
  I want to manage the canonical language list
  So that uploads and manifests only target known languages

  Scenario: Listing languages with their game counts
    Given I am signed in as a contributor
    When I GET "/api/languages"
    Then the response status should be 200
    And the response should be a list of 5 items
    And the response list should contain an item matching:
      """
      { "code": "en", "displayName": "English", "games": 2, "gamesInProduction": 2, "gamesInDevelopment": 0 }
      """
    And the response list should contain an item matching:
      """
      { "code": "fr", "games": 1, "gamesInProduction": 0, "gamesInDevelopment": 1 }
      """

  Scenario: Every language carries status, allowed transitions, script and direction
    Given I am signed in as a contributor
    When I GET "/api/languages/es"
    Then the response should match:
      """
      { "code": "es", "status": "active", "allowedTransitions": ["draft", "retired"], "script": "Latin", "direction": "ltr" }
      """

  Scenario: Filtering the list by status
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    And I GET "/api/languages?status=draft"
    Then the response should be a list of 1 items
    When I GET "/api/languages?status=draft,active"
    Then the response should be a list of 6 items
    When I GET "/api/languages?status=active"
    Then the response should be a list of 5 items
    When I GET "/api/languages?status=retired"
    Then the response should be a list of 0 items
    When I GET "/api/languages"
    Then the response should be a list of 6 items

  Scenario Outline: An unknown or empty status filter is rejected
    Given I am signed in as a contributor
    When I GET "/api/languages?status=<filter>"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | filter        |
      | bogus         |
      | draft,bogus   |
      | draft,,active |
      |               |

  Scenario: A repeated status parameter is rejected
    Given I am signed in as a contributor
    When I GET "/api/languages?status=draft&status=active"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: The state configuration is served before any language code
    Given I am signed in as a contributor
    When I GET "/api/languages/_states"
    Then the response status should be 200
    And the response should match:
      """
      {
        "initial": "draft",
        "states": [
          { "value": "draft", "label": "In setup", "pickable": true },
          { "value": "active", "label": "Active", "pickable": true },
          { "value": "retired", "label": "Retired", "pickable": false }
        ],
        "transitions": [
          { "from": "draft", "to": "active", "label": "Activate" },
          { "from": "draft", "to": "retired", "label": "Retire", "confirm": "A language with content is retired, not deleted: its assets stay in the language library and it disappears from pickers and new manifests." },
          { "from": "active", "to": "draft", "label": "Move to setup" },
          { "from": "active", "to": "retired", "label": "Retire", "confirm": "A language with content is retired, not deleted: its assets stay in the language library and it disappears from pickers and new manifests." },
          { "from": "retired", "to": "active", "label": "Reactivate" }
        ]
      }
      """

  Scenario: Completeness counts follow the live library rows
    Given I am signed in as an editor
    When I GET "/api/languages/haitian-creole"
    Then the response should match:
      """
      { "counts": { "graphemes": 0, "phonemes": 0, "words": 0, "sentences": 0 } }
      """
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "haitian-creole", "text": "ch" }
      """
    And I POST "/api/phonemes" with:
      """
      { "languageCode": "haitian-creole", "label": "ch" }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "haitian-creole", "text": "chat", "segments": [] }
      """
    And I POST "/api/sentences" with:
      """
      { "languageCode": "haitian-creole", "text": "Mwen renmen chat." }
      """
    And I remember the response field "id" as "first"
    And I POST "/api/sentences" with:
      """
      { "languageCode": "haitian-creole", "text": "Chat la dòmi." }
      """
    And I GET "/api/languages/haitian-creole"
    Then the response should match:
      """
      { "counts": { "graphemes": 1, "phonemes": 1, "words": 1, "sentences": 2 } }
      """
    When I DELETE "/api/sentences/{{first}}"
    And I GET "/api/languages"
    Then the response list should contain an item matching:
      """
      { "code": "haitian-creole", "counts": { "graphemes": 1, "phonemes": 1, "words": 1, "sentences": 1 } }
      """
    And the response list should contain an item matching:
      """
      { "code": "sw", "counts": { "graphemes": 0, "phonemes": 0, "words": 0, "sentences": 0 } }
      """

  Scenario: A created language has zero counts
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    Then the response should match:
      """
      { "counts": { "graphemes": 0, "phonemes": 0, "words": 0, "sentences": 0 } }
      """

  Scenario: Fetching one language
    Given I am signed in as a contributor
    When I GET "/api/languages/es"
    Then the response status should be 200
    And the response should match:
      """
      { "code": "es", "displayNameNative": "Español", "gamesInProduction": 1 }
      """

  Scenario: Creating a language
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "PT-br", "displayName": "Portuguese (Brazil)" }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/languages/pt-br"
    And the response should match:
      """
      { "code": "pt-br", "displayName": "Portuguese (Brazil)", "displayNameNative": "Portuguese (Brazil)", "tagId": "Portuguese (Brazil)" }
      """
    When I GET the returned location
    Then the response status should be 200

  Scenario: A new language is a draft, Latin and left to right unless told otherwise
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    Then the response status should be 201
    And the response should match:
      """
      { "code": "de", "status": "draft", "allowedTransitions": ["active", "retired"], "script": "Latin", "direction": "ltr" }
      """

  Scenario: A language is created with a script and a direction
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "ar", "displayName": "Arabic", "script": "Arabic", "direction": "rtl" }
      """
    Then the response status should be 201
    And the response should match:
      """
      { "code": "ar", "status": "draft", "script": "Arabic", "direction": "rtl" }
      """

  Scenario Outline: Rejecting a status, an unknown key, a script or a direction that is not allowed on create
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | body                                                          |
      | { "code": "de", "displayName": "German", "status": "active" } |
      | { "code": "de", "displayName": "German", "colour": "red" }    |
      | { "code": "de", "displayName": "German", "script": "Klingon" } |
      | { "code": "de", "displayName": "German", "direction": "ttb" } |

  Scenario: Script and direction can be edited, the status cannot
    Given I am signed in as an editor
    When I PATCH "/api/languages/fr" with:
      """
      { "script": "Bengali", "direction": "rtl" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "code": "fr", "script": "Bengali", "direction": "rtl", "status": "active" }
      """
    When I PATCH "/api/languages/fr" with:
      """
      { "status": "retired" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    When I PATCH "/api/languages/fr" with:
      """
      { "script": "Klingon" }
      """
    Then the response status should be 400

  Scenario: A language moves through its whole life cycle
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "xx", "displayName": "Test language" }
      """
    And I POST "/api/languages/xx/status" with:
      """
      { "status": "active" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "code": "xx", "status": "active", "allowedTransitions": ["draft", "retired"] }
      """
    When I POST "/api/languages/xx/status" with:
      """
      { "status": "draft" }
      """
    Then the response should match:
      """
      { "status": "draft", "allowedTransitions": ["active", "retired"] }
      """
    When I POST "/api/languages/xx/status" with:
      """
      { "status": "retired" }
      """
    Then the response should match:
      """
      { "status": "retired", "allowedTransitions": ["active"] }
      """
    When I POST "/api/languages/xx/status" with:
      """
      { "status": "active" }
      """
    Then the response should match:
      """
      { "status": "active" }
      """
    When I GET "/api/languages/xx"
    Then the response should match:
      """
      { "status": "active" }
      """

  Scenario: A refused move is a 409 INVALID_TRANSITION that says what is allowed
    Given I am signed in as an editor
    When I POST "/api/languages/es/status" with:
      """
      { "status": "active" }
      """
    Then the response status should be 409
    And the error code should be "INVALID_TRANSITION"
    And the error message should mention "from active to active"
    And the response should match:
      """
      { "error": { "details": { "from": "active", "to": "active", "allowed": ["draft", "retired"] } } }
      """
    When I POST "/api/languages/es/status" with:
      """
      { "status": "retired" }
      """
    And I POST "/api/languages/es/status" with:
      """
      { "status": "draft" }
      """
    Then the response status should be 409
    And the error code should be "INVALID_TRANSITION"
    And the response should match:
      """
      { "error": { "message": "Cannot change language \"es\" from retired to draft", "details": { "from": "retired", "to": "draft", "allowed": ["active"] } } }
      """
    When I GET "/api/languages/es"
    Then the response should match:
      """
      { "status": "retired" }
      """

  Scenario Outline: A bad status request is a 400, an unknown language a 404, a contributor a 403
    Given I am signed in as <role>
    When I POST "<path>" with:
      """
      <body>
      """
    Then the response status should be <status>

    Examples:
      | role           | path                      | body                           | status |
      | an editor      | /api/languages/es/status  | { "status": "archived" }       | 400    |
      | an editor      | /api/languages/es/status  | {}                             | 400    |
      | an editor      | /api/languages/es/status  | { "status": "draft", "x": 1 }  | 400    |
      | an editor      | /api/languages/zz/status  | { "status": "draft" }          | 404    |
      | a contributor  | /api/languages/es/status  | { "status": "draft" }          | 403    |

  Scenario: A draft language is seeded from the English template, once
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": [], "tags": ["animal"] }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "dog", "segments": [] }
      """
    And I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I see a cat." }
      """
    And I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "Gone soon." }
      """
    And I remember the response field "id" as "gone"
    And I DELETE "/api/sentences/{{gone}}"
    And I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    And I POST "/api/languages/de/seed-from-template"
    Then the response status should be 200
    And the response should match:
      """
      { "words": 2, "sentences": 1 }
      """
    When I GET "/api/languages/de"
    Then the response should match:
      """
      { "counts": { "graphemes": 0, "phonemes": 0, "words": 2, "sentences": 1 } }
      """
    When I GET "/api/words?language=de"
    Then the response should be a list of 2 items
    And the response list should contain an item matching:
      """
      { "text": "cat", "gloss": "cat", "tags": ["animal", "template"], "segments": [], "hasAudio": false, "publicAudioUrl": null }
      """
    And the response list should contain an item matching:
      """
      { "text": "dog", "gloss": "dog", "tags": ["template"] }
      """
    When I GET "/api/sentences?language=de"
    Then the response should be a list of 1 items
    And the response list should contain an item matching:
      """
      { "text": "I see a cat.", "gloss": "I see a cat.", "hasAudio": false }
      """
    When I POST "/api/languages/de/seed-from-template"
    Then the response status should be 200
    And the response should match:
      """
      { "words": 0, "sentences": 0 }
      """

  Scenario: Texts the target already has are skipped
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": [] }
      """
    And I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "de", "text": "cat", "segments": [], "gloss": "Katze" }
      """
    And I POST "/api/languages/de/seed-from-template"
    Then the response should match:
      """
      { "words": 0, "sentences": 0 }
      """
    When I GET "/api/words?language=de"
    Then the response list should contain an item matching:
      """
      { "text": "cat", "gloss": "Katze" }
      """

  Scenario: Only a language in setup is seeded
    Given I am signed in as an editor
    When I POST "/api/languages/fr/seed-from-template"
    Then the response status should be 409
    And the error code should be "CONFLICT"
    And the error message should mention "is not in setup"

  Scenario: Seeding an unknown language, as a contributor, and the template itself
    Given I am signed in as a contributor
    When I POST "/api/languages/de/seed-from-template"
    Then the response status should be 403
    Given I am signed in as an editor
    When I POST "/api/languages/zz/seed-from-template"
    Then the response status should be 404
    When I POST "/api/languages" with:
      """
      { "code": "xx", "displayName": "No template yet" }
      """
    And I POST "/api/languages/en/status" with:
      """
      { "status": "draft" }
      """
    And I POST "/api/languages/en/seed-from-template"
    Then the response status should be 200
    And the response should match:
      """
      { "words": 0, "sentences": 0 }
      """

  Scenario: The whole life cycle of a new language, end to end
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": [] }
      """
    And I POST "/api/languages" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    And I POST "/api/languages/pt/seed-from-template"
    Then the response should match:
      """
      { "words": 1, "sentences": 0 }
      """
    When I POST "/api/languages/pt/status" with:
      """
      { "status": "active" }
      """
    And I POST "/api/manifests" with:
      """
      { "type": "language", "name": "Portuguese", "langCode": "pt", "entries": [] }
      """
    Then the response status should be 201
    When I POST "/api/languages/pt/status" with:
      """
      { "status": "retired" }
      """
    And I POST "/api/manifests" with:
      """
      { "type": "language", "name": "Portuguese again", "langCode": "pt", "entries": [] }
      """
    Then the response status should be 409
    When I GET "/api/languages?status=draft,active"
    Then the response should be a list of 5 items
    When I GET "/api/languages?status=retired"
    Then the response should be a list of 1 items
    And the response list should contain an item matching:
      """
      { "code": "pt", "status": "retired", "allowedTransitions": ["active"], "counts": { "graphemes": 0, "phonemes": 0, "words": 1, "sentences": 0 } }
      """
    When I DELETE "/api/languages/pt"
    Then the response status should be 409
    And the error message should mention "; retire it instead"
    When I POST "/api/languages/pt/status" with:
      """
      { "status": "active" }
      """
    And I GET "/api/languages?status=draft,active"
    Then the response should be a list of 6 items

  Scenario: Language codes are unique
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "en", "displayName": "English again" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario Outline: Rejecting invalid language details
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "<code>", "displayName": "<displayName>" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | code        | displayName |
      | not a code! | Something   |
      | xx          |             |

  Scenario: Contributors cannot create languages
    Given I am signed in as a contributor
    When I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    Then the response status should be 403

  Scenario: Editing a language's display fields
    Given I am signed in as an editor
    When I PATCH "/api/languages/fr" with:
      """
      { "displayNameNative": "Français (FR)", "description": "" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "code": "fr", "displayName": "French", "displayNameNative": "Français (FR)", "description": "" }
      """

  Scenario: The language code cannot be changed
    Given I am signed in as an editor
    When I PATCH "/api/languages/fr" with:
      """
      { "code": "fr-fr" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Editing a language that does not exist
    Given I am signed in as an editor
    When I PATCH "/api/languages/zz" with:
      """
      { "displayName": "Nothing" }
      """
    Then the response status should be 404

  Scenario: A change with nothing to change answers the language as it is and asks for no rebuild (Git Issue #71)
    Given I am signed in as an editor
    When I PATCH "/api/languages/fr" with:
      """
      {}
      """
    Then the response status should be 200
    And the response should match:
      """
      { "code": "fr", "displayName": "French" }
      """
    When I GET "/api/publishing"
    Then the response field "rebuild.requestId" should equal 3
    When I PATCH "/api/languages/zz" with:
      """
      {}
      """
    Then the response status should be 404

  Scenario: A change asks for one rebuild (Git Issue #71)
    Given I am signed in as an editor
    When I PATCH "/api/languages/fr" with:
      """
      { "description": "Changed" }
      """
    Then the response status should be 200
    When I GET "/api/publishing"
    Then the response field "rebuild.requestId" should equal 4

  Scenario: Deleting a language without content
    Given I am signed in as an editor
    When I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204
    And the response body should be empty
    When I GET "/api/languages/haitian-creole"
    Then the response status should be 404

  Scenario: A created language has an empty language manifest; deleting the language deletes it (#121, Story 3 scenario 8)
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    Then the response status should be 201
    When I GET "/api/game-manifests/language/pt"
    Then the response status should be 200
    And the response should match:
      """
      { "purpose": "language", "langCode": "pt", "name": "Portuguese", "version": 1, "entries": [], "createdBy": "system" }
      """
    When I DELETE "/api/languages/pt"
    Then the response status should be 204
    When I GET "/api/game-manifests?language=pt"
    Then the response field "items" should be a list whose "id" values are ""
    When I GET "/api/game-manifests/language/pt"
    Then the response status should be 404

  Scenario: A retired language with content is still not deleted
    Given I am signed in as an admin
    When I POST "/api/languages/en/status" with:
      """
      { "status": "retired" }
      """
    And I DELETE "/api/languages/en"
    Then the response status should be 409
    And the error message should mention "; retire it instead"

  Scenario: Languages with content cannot be deleted
    Given I am signed in as an admin
    When I DELETE "/api/languages/en"
    Then the response status should be 409
    And the error message should mention "has content"
    And the error message should mention "; retire it instead"

  Scenario: Deleting a language that does not exist
    Given I am signed in as an admin
    When I DELETE "/api/languages/zz"
    Then the response status should be 404

  Scenario: A language with graphemes, phonemes or words cannot be deleted (spec 009)
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "haitian-creole", "label": "ou" }
      """
    And I remember the response field "id" as "phoneme"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error message should mention "graphemes, phonemes or words and cannot be deleted; retire it instead"
    When I DELETE "/api/phonemes/{{phoneme}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204

  Scenario: A language with recordings cannot be deleted, though what they were of is (Git Issue #39, R-60)
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "haitian-creole", "text": "ba" }
      """
    And I remember the response field "id" as "syllable"
    And I PUT a "audio/mpeg" file to "/api/syllables/{{syllable}}/audio"
    And I DELETE "/api/syllables/{{syllable}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error code should be "CONFLICT"
    And the error message should mention "This language has recordings that are kept; it cannot be deleted; retire it instead"

  Scenario: A language that app contents use cannot be deleted (spec 010)
    Given I am signed in as an editor
    When I POST the English starter fixture as "Kreyòl levels" in "haitian-creole" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    And I remember the response field "id" as "content"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error code should be "CONFLICT"
    And the error message should mention "app contents and cannot be deleted; retire it instead"
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{content}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204
