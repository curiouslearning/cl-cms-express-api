Feature: UI text repository (Git Issue #43, spec 043)
  A UI text and its registry row are written in one transaction. It is unique per language by its app key (the same
  text may stand under several keys), its library key is built from that app key, and the English is listed in its
  file's order. The mock and Postgres implementations both pass these scenarios.

  Background:
    Given a library repository for UI text

  Scenario: Inserting registers the UI text with a library key built from its app key
    When I insert the UI text "common.tryAgain" "Try again" in "en"
    Then the write should return the UI text "common.tryAgain" "Try again"
    And the UI text "common.tryAgain" in "en" should have the live registry key "en.ui_text.common-tryagain"
    And the registry text of the UI text "common.tryAgain" in "en" should be "Try again"

  Scenario: An app key is taken once per language, while a text may repeat under other keys
    When I insert the UI text "common.cancel" "Cancel" in "en"
    And I insert the UI text "children.cancel" "Cancel" in "en"
    Then the write should return the UI text "children.cancel" "Cancel"
    When I insert the UI text "common.cancel" "Cancel again" in "en"
    Then the write should report "taken"
    And the registry should hold 2 UI text rows for "en"
    When I insert the UI text "common.cancel" "Annuler" in "fr"
    Then the write should return the UI text "common.cancel" "Annuler"

  Scenario: An unknown language is refused and registers nothing
    When I insert the UI text "common.cancel" "Cancel" in "zz"
    Then the write should report "no-language"
    And the registry should hold 0 UI text rows for "zz"

  Scenario: Spaces at the start or end of a text are kept
    When I insert the UI text "parent.ofGoalMin" " of {goal} minutes" in "en"
    Then the write should return the UI text "parent.ofGoalMin" " of {goal} minutes"

  Scenario: A language's UI text is listed in its position order, rows without a position last
    Given the UI text "b.second" "Second" in "en" at position 1
    And the UI text "c.unplaced" "Unplaced" in "en"
    And the UI text "a.first" "First" in "en" at position 0
    Then the UI texts of "en" should be "a.first, b.second, c.unplaced"

  Scenario: Every language's row of an app key is found by that key, the English first
    Given the UI text "common.cancel" "Annuler" in "fr"
    And the UI text "common.cancel" "Cancel" in "en" at position 0
    And the UI text "common.close" "Close" in "en" at position 1
    Then the rows with the app key "common.cancel" should be "en: Cancel, fr: Annuler"

  Scenario: Changing the text keeps the library key and touches the registry row
    Given the UI text "common.tryAgain" "Try again" in "en" at position 0
    When I change the UI text "common.tryAgain" in "en" to "Try again later"
    Then the write should return the UI text "common.tryAgain" "Try again later"
    And the UI text "common.tryAgain" in "en" should have the live registry key "en.ui_text.common-tryagain"
    And the registry text of the UI text "common.tryAgain" in "en" should be "Try again later"

  Scenario: Deleting returns the row with its recording and retires the registry row, whose key stays reserved
    Given the UI text "common.cancel" "Cancel" in "en" with the recording "ui-texts/x/audio.wav"
    When I delete the UI text "common.cancel" in "en"
    Then the deleted UI text should have the recording "ui-texts/x/audio.wav"
    And the UI texts of "en" should be ""
    And the registry row of the deleted UI text should be retired
    When I insert the UI text "common.cancel" "Cancel" in "en"
    Then the UI text "common.cancel" in "en" should have the live registry key "en.ui_text.common-cancel-2"

  Scenario: UI text is counted per language for the language delete guard
    Given the UI text "common.cancel" "Cancel" in "en" at position 0
    And the UI text "common.close" "Close" in "en" at position 1
    And the UI text "common.cancel" "Annuler" in "fr"
    Then "en" should count 2 UI texts
    And "fr" should count 1 UI text

  Scenario Outline: A write whose registry call fails changes nothing
    Given the UI text "common.cancel" "Cancel" in "en" at position 0
    And the registry will fail after "<call>"
    When I try to "<operation>"
    Then the operation should have failed
    And the UI texts and the registry should be unchanged

    Examples:
      | call     | operation        |
      | register | create a UI text |
      | touch    | change a UI text |
      | retire   | delete a UI text |
