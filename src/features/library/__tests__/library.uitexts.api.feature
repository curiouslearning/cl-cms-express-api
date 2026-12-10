Feature: UI text (Git Issue #43, piece 1)
  The parent app's UI text lives in the language library, one row per key and language. English ("en") is the source:
  its strings come from the app's English file, through a preview first, and keep the file's order and their spaces.
  A translation needs its key in English, keeps the English placeholders and records the English it was made from.
  Every UI text has a registry row (type "ui_text", key from the app's key), so it is in snapshots. Seed: languages
  include English ("en"), French ("fr") and Haitian Creole ("haitian-creole", no content).

  Scenario: The preview of a first import lists every string as new and writes nothing
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import/preview" with:
      """
      { "strings": { "common.cancel": "Cancel", "parent.ofGoalMin": " of {goal} minutes", "children.cancel": "Cancel" } }
      """
    Then the response status should be 200
    And the response field "languageCode" should equal "en"
    And the response field "total" should equal 3
    And the response field "added" should be a list of 3 items
    And the response field "added.0" should equal { "uiKey": "common.cancel", "text": "Cancel" }
    And the response field "changed" should equal []
    And the response field "unchanged" should equal 0
    And the response field "notInFile" should equal []
    And the response field "applied" should equal false
    When I GET "/api/ui-texts?language=en"
    Then the response should be a list of 0 items

  Scenario: An import adds the strings in the file's order, spaces kept, with keys from the app's keys
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "parent.ofGoalMin": " of {goal} minutes", "children.cancel": "Cancel" } }
      """
    Then the response status should be 200
    And the response field "added" should be a list of 3 items
    And the response field "applied" should equal true
    When I GET "/api/ui-texts?language=en"
    Then the response should be a list of 3 items
    And the response field "0.uiKey" should equal "common.cancel"
    And the response field "0.key" should equal "en.ui_text.common-cancel"
    And the response field "0.text" should equal "Cancel"
    And the response field "0.languageCode" should equal "en"
    And the response field "0.sourceText" should equal null
    And the response field "0.hasAudio" should equal false
    And the response field "1.uiKey" should equal "parent.ofGoalMin"
    And the response field "1.text" should equal " of {goal} minutes"
    And the response field "1.key" should equal "en.ui_text.parent-ofgoalmin"
    And the response field "2.uiKey" should equal "children.cancel"
    And the response field "2.text" should equal "Cancel"

  Scenario: A second import adds, changes and reorders; strings the file lacks are listed and kept
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "parent.ofGoalMin": " of {goal} minutes", "children.cancel": "Cancel" } }
      """
    And I POST "/api/ui-texts/import/preview" with:
      """
      { "strings": { "children.cancel": "Cancel", "common.cancel": "Close", "common.back": "Back" } }
      """
    Then the response status should be 200
    And the response field "total" should equal 3
    And the response field "added" should equal [{ "uiKey": "common.back", "text": "Back" }]
    And the response field "changed" should equal [{ "uiKey": "common.cancel", "from": "Cancel", "to": "Close" }]
    And the response field "unchanged" should equal 1
    And the response field "notInFile" should equal [{ "uiKey": "parent.ofGoalMin", "text": " of {goal} minutes" }]
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "children.cancel": "Cancel", "common.cancel": "Close", "common.back": "Back" } }
      """
    Then the response field "applied" should equal true
    When I GET "/api/ui-texts?language=en"
    Then the response should be a list of 4 items
    And the response field "0.uiKey" should equal "children.cancel"
    And the response field "1.uiKey" should equal "common.cancel"
    And the response field "1.text" should equal "Close"
    And the response field "1.key" should equal "en.ui_text.common-cancel"
    And the response field "2.uiKey" should equal "common.back"
    And the response field "3.uiKey" should equal "parent.ofGoalMin"

  Scenario: Importing the same file again changes nothing
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "common.back": "Back" } }
      """
    And I GET "/api/ui-texts?language=en"
    And I remember the response field "0.updatedAt" as "before"
    And I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "common.back": "Back" } }
      """
    Then the response field "added" should equal []
    And the response field "changed" should equal []
    And the response field "unchanged" should equal 2
    When I GET "/api/ui-texts?language=en"
    Then the response field "0.updatedAt" should be the remembered "before"

  Scenario Outline: A file that isn't a flat list of keys and texts is refused, and nothing is written
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    When I GET "/api/ui-texts?language=en"
    Then the response should be a list of 0 items

    Examples:
      | body                                                         |
      | { "strings": {} }                                            |
      | { "strings": { "common.cancel": "Cancel", "common.n": 1 } }  |
      | { "strings": { "common": { "cancel": "Cancel" } } }          |
      | { "strings": { "common cancel": "Cancel" } }                 |
      | { "strings": { "common..cancel": "Cancel" } }                |
      | { "strings": { "common.cancel": "   " } }                    |
      | { "common.cancel": "Cancel" }                                |
      | { "strings": { "common.cancel": "Cancel" }, "language": "fr" } |

  Scenario: UI text is in the library's lists, its summary and its snapshots
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "common.back": "Back" } }
      """
    And I GET "/api/library/assets?language=en&type=ui_text"
    Then the response field "total" should equal 2
    And the response field "items.0.type" should equal "ui_text"
    And the response field "items.0.text" should equal "Back"
    And the response field "items.0.audioUrl" should equal null
    And I remember the response field "items.0.id" as "back"
    When I GET "/api/library/assets/{{back}}"
    Then the response field "detail.type" should equal "ui_text"
    When I GET "/api/library/summary?language=en"
    Then the response field "counts.ui_text.total" should equal 2
    And the response field "counts.ui_text.missingAudio" should equal 0
    When I POST "/api/library/snapshots" with:
      """
      { "languageCode": "en" }
      """
    Then the response status should be 201
    And the response field "counts.ui_text" should equal 2
    And the response field "items" should contain an item with "key" equal to "en.ui_text.common-back"

  Scenario: An editor translates a string; the translation records the English it was made from
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.tryAgain": "Try again", "common.back": "Back" } }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.tryAgain", "text": "Réessayer" }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/ui-texts/[0-9a-f-]{36}$"
    And the response field "uiKey" should equal "common.tryAgain"
    And the response field "key" should equal "fr.ui_text.common-tryagain"
    And the response field "languageCode" should equal "fr"
    And the response field "text" should equal "Réessayer"
    And the response field "sourceText" should equal "Try again"
    And I remember the response field "id" as "fr"
    When I GET "/api/ui-texts?language=fr"
    Then the response should be a list of 1 item
    When I PATCH "/api/ui-texts/{{fr}}" with:
      """
      { "text": "Essayer encore" }
      """
    Then the response status should be 200
    And the response field "text" should equal "Essayer encore"
    And the response field "key" should equal "fr.ui_text.common-tryagain"
    When I GET "/api/ui-texts/{{fr}}"
    Then the response field "text" should equal "Essayer encore"

  Scenario: A translation is made from the English as it is when the translation is written
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.tryAgain": "Try again" } }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.tryAgain", "text": "Réessayer" }
      """
    And I remember the response field "id" as "fr"
    And I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.tryAgain": "Try once more" } }
      """
    And I GET "/api/ui-texts/{{fr}}"
    Then the response field "sourceText" should equal "Try again"
    When I PATCH "/api/ui-texts/{{fr}}" with:
      """
      { "text": "Réessayez" }
      """
    Then the response field "sourceText" should equal "Try once more"

  Scenario: A translation needs its key in English
    Given I am signed in as an editor
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.tryAgain", "text": "Réessayer" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the error message should mention "English"

  Scenario: A translation keeps the English placeholders, and spaces at its ends
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "parent.ofGoalMin": " of {goal} minutes" } }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "parent.ofGoalMin", "text": " sur {but} minutes" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the error message should mention "{goal}"
    And the error message should mention "{but}"
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "parent.ofGoalMin", "text": " sur {goal} minutes" }
      """
    Then the response status should be 201
    And the response field "text" should equal " sur {goal} minutes"
    And I remember the response field "id" as "fr"
    When I PATCH "/api/ui-texts/{{fr}}" with:
      """
      { "text": "sur minutes" }
      """
    Then the response status should be 400
    And the error message should mention "{goal}"

  Scenario: A key is unique per language; texts may repeat
    Given I am signed in as an editor
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "en", "uiKey": "common.cancel", "text": "Cancel" }
      """
    Then the response status should be 201
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "en", "uiKey": "children.cancel", "text": "Cancel" }
      """
    Then the response status should be 201
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "en", "uiKey": "common.cancel", "text": "Stop" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"
    And the error message should mention "common.cancel"

  Scenario: An English string added by hand goes to the end of the list
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "common.back": "Back" } }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "en", "uiKey": "common.aaa", "text": "First by name" }
      """
    And I GET "/api/ui-texts?language=en"
    Then the response should be a list of 3 items
    And the response field "2.uiKey" should equal "common.aaa"

  Scenario: An English string with translations can't be deleted until they are
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.tryAgain": "Try again" } }
      """
    And I GET "/api/ui-texts?language=en"
    And I remember the response field "0.id" as "en"
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.tryAgain", "text": "Réessayer" }
      """
    And I remember the response field "id" as "fr"
    And I DELETE "/api/ui-texts/{{en}}"
    Then the response status should be 409
    And the error message should mention "1 translation"
    When I DELETE "/api/ui-texts/{{fr}}"
    Then the response status should be 204
    When I DELETE "/api/ui-texts/{{en}}"
    Then the response status should be 204
    When I GET "/api/library/assets/{{en}}"
    Then the response status should be 404

  Scenario: A translation can have a recording; deleting the translation removes it
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.tryAgain": "Try again" } }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.tryAgain", "text": "Réessayer" }
      """
    And I remember the response field "id" as "fr"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/ui-texts/{{fr}}/audio"
    Then the response status should be 200
    And the response field "hasAudio" should equal true
    And the object store should hold "ui-texts/{{fr}}/audio.mp3"
    When I GET the file "/api/ui-texts/{{fr}}/audio"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    When I GET "/api/library/assets?language=fr&type=ui_text"
    Then the response field "items.0.audioUrl" should equal "/api/ui-texts/{{fr}}/audio"
    When I DELETE "/api/ui-texts/{{fr}}/audio"
    Then the response status should be 204
    When I GET "/api/ui-texts/{{fr}}"
    Then the response field "hasAudio" should equal false
    And the object store should not hold "ui-texts/{{fr}}/audio.mp3"
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/ui-texts/{{fr}}/audio"
    And I DELETE "/api/ui-texts/{{fr}}"
    Then the response status should be 204
    And the object store should not hold "ui-texts/{{fr}}/audio.mp3"

  Scenario: Contributors read UI text but cannot import or change it
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.tryAgain": "Try again" } }
      """
    And I GET "/api/ui-texts?language=en"
    And I remember the response field "0.id" as "en"
    Given I am signed in as a contributor
    When I GET "/api/ui-texts?language=en"
    Then the response status should be 200
    When I POST "/api/ui-texts/import/preview" with:
      """
      { "strings": { "common.tryAgain": "Try again" } }
      """
    Then the response status should be 403
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.tryAgain": "Try again" } }
      """
    Then the response status should be 403
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.tryAgain", "text": "Réessayer" }
      """
    Then the response status should be 403
    When I PATCH "/api/ui-texts/{{en}}" with:
      """
      { "text": "Again" }
      """
    Then the response status should be 403
    When I DELETE "/api/ui-texts/{{en}}"
    Then the response status should be 403

  Scenario: A language with UI text can't be deleted
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.tryAgain": "Try again" } }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "haitian-creole", "uiKey": "common.tryAgain", "text": "Eseye ankò" }
      """
    And I remember the response field "id" as "ht"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error message should mention "library assets"
    When I DELETE "/api/ui-texts/{{ht}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204

  Scenario Outline: Bad input is a 400
    Given I am signed in as an editor
    When I <method> "<url>" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | method | url                                                 | body                                                               |
      | POST   | /api/ui-texts                                       | { "languageCode": "zz", "uiKey": "common.cancel", "text": "Cancel" } |
      | POST   | /api/ui-texts                                       | { "languageCode": "en", "uiKey": "common.cancel", "text": "  " }    |
      | POST   | /api/ui-texts                                       | { "languageCode": "en", "uiKey": "common cancel", "text": "Cancel" } |
      | POST   | /api/ui-texts                                       | { "languageCode": "en", "text": "Cancel" }                         |
      | POST   | /api/ui-texts                                       | { "languageCode": "en", "uiKey": "common.cancel", "text": "Cancel", "x": 1 } |
      | PATCH  | /api/ui-texts/10000000-0000-4000-8000-000000000001  | { "uiKey": "common.back" }                                         |

  Scenario: Malformed ids and a missing language are 400; an unknown UI text is 404
    Given I am signed in as an editor
    When I GET "/api/ui-texts/not-a-uuid"
    Then the response status should be 400
    When I GET "/api/ui-texts"
    Then the response status should be 400
    When I GET "/api/ui-texts/10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I DELETE "/api/ui-texts/10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I PATCH "/api/ui-texts/10000000-0000-4000-8000-0000000000ff" with:
      """
      { "text": "Again" }
      """
    Then the response status should be 404

  Scenario: A translation's list follows the English order, not the order of the app keys
    Given I am signed in as an editor
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "children.cancel": "Cancel" } }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "children.cancel", "text": "Annuler" }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.cancel", "text": "Annuler" }
      """
    And I GET "/api/ui-texts?language=fr"
    Then the response should be a list of 2 items
    And the response field "0.uiKey" should equal "common.cancel"
    And the response field "1.uiKey" should equal "children.cancel"
