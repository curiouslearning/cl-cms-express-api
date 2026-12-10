Feature: UI text review, audit and export (Git Issue #43, piece 2)
  A translation is missing (no row), a draft, out of date or approved. Adding a translation or changing its wording makes
  it a draft. An editor approves it from a signed-in session (a token can't), which records who and when and the
  English it now matches. When the English changes, its translations are out of date until rewritten or approved as is.
  The audit counts every language but English and retired ones. The export of a language holds every English key, in
  English order, with the approved, up-to-date translation where there is one and the English elsewhere.

  Background:
    Given I am signed in as an editor
    And I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "parent.levelOf": "Level {x} of {y}", "common.back": "Back" } }
      """
    And I GET "/api/ui-texts?language=en"
    And I remember the response field "0.id" as "cancelEn"
    And I remember the response field "1.id" as "levelEn"
    And I remember the response field "2.id" as "backEn"

  Scenario: A new translation is a draft; approving it from a session records who and when, and not as an update
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.cancel", "text": "Annuler" }
      """
    Then the response status should be 201
    And the response field "state" should equal "draft"
    And the response field "approvedAt" should equal null
    And the response field "approvedBy" should equal null
    And I remember the response field "id" as "cancel"
    And I remember the response field "updatedAt" as "saved"
    When I POST "/api/ui-texts/{{cancel}}/approval"
    Then the response status should be 200
    And the response field "state" should equal "approved"
    And the response field "approvedBy" should equal "editor@curiouslearning.org"
    And the response field "approvedAt" should match "^\d{4}-\d{2}-\d{2}T"
    And the response field "sourceText" should equal "Cancel"
    And the response field "updatedAt" should be the remembered "saved"
    When I GET "/api/ui-texts?language=fr"
    Then the response field "0.state" should equal "approved"
    When I GET "/api/ui-texts?language=en"
    Then the response field "0.state" should equal null
    And the response field "0.approvedAt" should equal null

  Scenario: Rewording an approved translation makes it a draft again; saving the same text changes nothing (PIN P19)
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.cancel", "text": "Annuler" }
      """
    And I remember the response field "id" as "cancel"
    And I POST "/api/ui-texts/{{cancel}}/approval"
    And I PATCH "/api/ui-texts/{{cancel}}" with:
      """
      { "text": "Annuler" }
      """
    Then the response status should be 200
    And the response field "state" should equal "approved"
    When I PATCH "/api/ui-texts/{{cancel}}" with:
      """
      { "text": "Annuler tout" }
      """
    Then the response status should be 200
    And the response field "state" should equal "draft"
    And the response field "approvedAt" should equal null
    And the response field "approvedBy" should equal null

  Scenario: When the English changes, its translations are out of date until rewritten or approved as is
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.cancel", "text": "Annuler" }
      """
    And I remember the response field "id" as "cancel"
    And I POST "/api/ui-texts/{{cancel}}/approval"
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.back", "text": "Retour" }
      """
    And I remember the response field "id" as "back"
    And I PATCH "/api/ui-texts/{{cancelEn}}" with:
      """
      { "text": "Cancel it" }
      """
    And I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel it", "parent.levelOf": "Level {x} of {y}", "common.back": "Go back" } }
      """
    And I GET "/api/ui-texts/{{cancel}}"
    Then the response field "state" should equal "outOfDate"
    And the response field "sourceText" should equal "Cancel"
    And the response field "approvedBy" should equal "editor@curiouslearning.org"
    When I GET "/api/ui-texts/{{back}}"
    Then the response field "state" should equal "outOfDate"
    And the response field "sourceText" should equal "Back"
    When I PATCH "/api/ui-texts/{{cancel}}" with:
      """
      { "text": "Annuler" }
      """
    Then the response field "state" should equal "outOfDate"
    When I POST "/api/ui-texts/{{cancel}}/approval"
    Then the response status should be 200
    And the response field "state" should equal "approved"
    And the response field "sourceText" should equal "Cancel it"
    When I PATCH "/api/ui-texts/{{back}}" with:
      """
      { "text": "Revenir" }
      """
    Then the response field "state" should equal "draft"
    And the response field "sourceText" should equal "Go back"

  Scenario: Approving as is is refused when the English lost a placeholder (PIN P18)
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "parent.levelOf", "text": "Niveau {x} sur {y}" }
      """
    And I remember the response field "id" as "level"
    And I PATCH "/api/ui-texts/{{levelEn}}" with:
      """
      { "text": "Level {x}" }
      """
    And I POST "/api/ui-texts/{{level}}/approval"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the error message should mention "The translation doesn't match the English placeholders: {y} isn't in the English"
    When I GET "/api/ui-texts/{{level}}"
    Then the response field "state" should equal "outOfDate"
    And the response field "approvedAt" should equal null

  Scenario: Approving as is is refused when the English gained a placeholder (PIN P18)
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "parent.levelOf", "text": "Niveau {x} sur {y}" }
      """
    And I remember the response field "id" as "level"
    And I PATCH "/api/ui-texts/{{levelEn}}" with:
      """
      { "text": "Level {x} of {y} in {z}" }
      """
    And I POST "/api/ui-texts/{{level}}/approval"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the error message should mention "The translation doesn't match the English placeholders: it must keep {z}"
    When I GET "/api/ui-texts/{{level}}"
    Then the response field "state" should equal "outOfDate"
    And the response field "approvedAt" should equal null

  Scenario: Only an editor in a signed-in session approves, and only a translation
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.cancel", "text": "Annuler" }
      """
    And I remember the response field "id" as "cancel"
    And I POST "/api/ui-texts/{{cancelEn}}/approval"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the error message should mention "English needs no approval"
    When I POST "/api/ui-texts/00000000-0000-4000-8000-000000000999/approval"
    Then the response status should be 404
    Given I am signed in as a contributor
    When I POST "/api/ui-texts/{{cancel}}/approval"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I POST "/api/ui-texts/{{cancel}}/approval"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    When I GET "/api/ui-texts/{{cancel}}"
    Then the response field "state" should equal "draft"

  Scenario: The audit counts each language but English and retired ones, with the keys that need work in English order
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.cancel", "text": "Annuler" }
      """
    And I remember the response field "id" as "cancel"
    And I POST "/api/ui-texts/{{cancel}}/approval"
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "parent.levelOf", "text": "Niveau {x} sur {y}" }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "es", "uiKey": "common.back", "text": "Atrás" }
      """
    And I remember the response field "id" as "atras"
    And I POST "/api/ui-texts/{{atras}}/approval"
    And I PATCH "/api/ui-texts/{{backEn}}" with:
      """
      { "text": "Go back" }
      """
    And I POST "/api/languages/haitian-creole/status" with:
      """
      { "status": "retired" }
      """
    Given I am signed in as a contributor
    When I GET "/api/ui-texts/audit"
    Then the response status should be 200
    And the response field "sourceLanguage" should equal "en"
    And the response field "total" should equal 3
    And the response field "languages" should be a list whose "languageCode" values are "es, fr, sw"
    And the response field "languages" should include an item matching:
      """
      {
        "languageCode": "fr",
        "displayName": "French",
        "counts": { "missing": 1, "draft": 1, "outOfDate": 0, "approved": 1 },
        "keys": { "missing": ["common.back"], "draft": ["parent.levelOf"], "outOfDate": [] }
      }
      """
    And the response field "languages" should include an item matching:
      """
      {
        "languageCode": "es",
        "counts": { "missing": 2, "draft": 0, "outOfDate": 1, "approved": 0 },
        "keys": { "missing": ["common.cancel", "parent.levelOf"], "draft": [], "outOfDate": ["common.back"] }
      }
      """
    And the response field "languages" should include an item matching:
      """
      {
        "languageCode": "sw",
        "counts": { "missing": 3, "draft": 0, "outOfDate": 0, "approved": 0 },
        "keys": { "missing": ["common.cancel", "parent.levelOf", "common.back"], "draft": [], "outOfDate": [] }
      }
      """

  Scenario: The French file has every English key in English order, French only where approved and up to date
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.cancel", "text": "Annuler" }
      """
    And I remember the response field "id" as "cancel"
    And I POST "/api/ui-texts/{{cancel}}/approval"
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "common.back", "text": "Retour" }
      """
    And I POST "/api/ui-texts" with:
      """
      { "languageCode": "fr", "uiKey": "parent.levelOf", "text": "Niveau {x} sur {y}" }
      """
    And I remember the response field "id" as "level"
    And I POST "/api/ui-texts/{{level}}/approval"
    And I PATCH "/api/ui-texts/{{levelEn}}" with:
      """
      { "text": "Level {x} of {y} reached" }
      """
    Given I am signed in as a contributor
    When I GET "/api/ui-texts/export?language=fr"
    Then the response status should be 200
    And the response header "Content-Disposition" should be "attachment; filename="fr.json""
    And the response header "Content-Type" should contain "application/json"
    And the response body should be, with a final newline:
      """
      {
        "common.cancel": "Annuler",
        "parent.levelOf": "Level {x} of {y} reached",
        "common.back": "Back"
      }
      """

  Scenario: The English file gives back what was imported, spaces kept
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.cancel": "Cancel", "parent.ofGoalMin": " of {goal} minutes", "common.back": "Back" } }
      """
    And I GET "/api/ui-texts/export?language=en"
    Then the response status should be 200
    And the response header "Content-Disposition" should be "attachment; filename="en.json""
    And the response body should be, with a final newline:
      """
      {
        "common.cancel": "Cancel",
        "parent.ofGoalMin": " of {goal} minutes",
        "common.back": "Back",
        "parent.levelOf": "Level {x} of {y}"
      }
      """

  Scenario: An export is refused for an unknown language, and when there's no English UI text (PIN P20)
    When I GET "/api/ui-texts/export?language=xx"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the error message should mention "Unknown language"
    When I DELETE "/api/ui-texts/{{cancelEn}}"
    And I DELETE "/api/ui-texts/{{levelEn}}"
    And I DELETE "/api/ui-texts/{{backEn}}"
    And I GET "/api/ui-texts/export?language=fr"
    Then the response status should be 409
    And the error message should mention "There's no English UI text yet"
