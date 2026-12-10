Feature: UI text service (Git Issue #43, spec 043)
  The rules of UI text, over in-memory fakes: a translation's state against the English as it is now, its
  placeholders, the import's order, an approval that is not an update, the audit's languages and the app's file.

  Background:
    Given a UI text service with the languages "en, es, fr, ht", where "ht" is retired and "es" is a draft
    And the English file is imported:
      """
      { "common.cancel": "Cancel", "parent.levelOf": "Level {x} of {y}", "common.close": "Close" }
      """

  Scenario: A new translation is a draft until approved, and a reworded one is a draft again
    When I translate "common.cancel" into "fr" as "Annuler"
    Then the "fr" translation of "common.cancel" should be "draft"
    When I approve the "fr" translation of "common.cancel" as "editor@example.org"
    Then the "fr" translation of "common.cancel" should be "approved"
    And it should record the approver "editor@example.org" and the English "Cancel"
    When I reword the "fr" translation of "common.cancel" as "Annuler tout"
    Then the "fr" translation of "common.cancel" should be "draft"

  Scenario: A change of the English makes its translation out of date until it is approved as it is
    Given "common.cancel" is translated into "fr" as "Annuler" and approved
    When the English file is imported:
      """
      { "common.cancel": "Cancel now", "parent.levelOf": "Level {x} of {y}", "common.close": "Close" }
      """
    Then the "fr" translation of "common.cancel" should be "outOfDate"
    When I approve the "fr" translation of "common.cancel" as "editor@example.org"
    Then the "fr" translation of "common.cancel" should be "approved"
    And it should record the approver "editor@example.org" and the English "Cancel now"

  Scenario Outline: A translation must keep the English placeholders and add none
    When I try to translate "parent.levelOf" into "fr" as "<text>"
    Then a "ValidationError" should be raised saying "<problem>"

    Examples:
      | text                   | problem                     |
      | Niveau {x}             | it must keep {y}            |
      | Niveau {x} sur {y} {z} | {z} isn't in the English    |
      | Niveau                 | it must keep {x}, {y}       |

  Scenario: Approving is not an update: the update time stays
    Given "common.cancel" is translated into "fr" as "Annuler"
    When I approve the "fr" translation of "common.cancel" as "editor@example.org"
    Then the "fr" translation of "common.cancel" should have kept its update time

  Scenario: English needs no approval
    When I try to approve the English of "common.cancel"
    Then a "ValidationError" should be raised saying "English needs no approval"

  Scenario: A re-import follows the file's order and keeps the strings the file lacks, after the others
    When the English file is imported:
      """
      { "common.close": "Close", "common.cancel": "Cancel" }
      """
    Then the import should report 0 new, 0 changed, 2 unchanged, and "parent.levelOf" not in the file
    And the English keys should be "common.close, common.cancel, parent.levelOf"

  Scenario: The audit leaves out English and retired languages, keeps a draft one, and counts each state
    Given "common.cancel" is translated into "fr" as "Annuler" and approved
    And "common.close" is translated into "fr" as "Fermer"
    Then the audit should list "es, fr" for 3 English strings
    And the audit should count for "fr": 1 missing, 1 draft, 0 out of date, 1 approved
    And the audit should count for "es": 3 missing, 0 draft, 0 out of date, 0 approved

  Scenario: The app's file uses approved, up-to-date translations and keeps the English order
    Given "common.cancel" is translated into "fr" as "Annuler" and approved
    And "common.close" is translated into "fr" as "Fermer"
    And the English string "2" "Two" is added by hand
    And "2" is translated into "fr" as "Deux" and approved
    When I export the "fr" file
    Then the file should be "fr.json", reading:
      """
      {
        "common.cancel": "Annuler",
        "parent.levelOf": "Level {x} of {y}",
        "common.close": "Close",
        "2": "Deux"
      }
      """
