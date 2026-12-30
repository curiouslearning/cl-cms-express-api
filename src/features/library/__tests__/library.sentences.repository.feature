Feature: Sentence repository (spec 019)
  A sentence and its registry row are written in one transaction: a registry that does its write and then fails
  leaves both unchanged, a taken text leaves no row, and a referenced sentence cannot be deleted. The mock and Postgres
  implementations both pass these scenarios.

  Background:
    Given a library repository for sentences

  Scenario: Inserting registers the sentence with a stable key
    When I insert the sentence "I eat" in "sw"
    Then the write should return the sentence "I eat"
    And the sentence "I eat" in "sw" should have the live registry key "sw.sentence.i-eat"

  Scenario: A taken text leaves no registry row; another language may use the text
    When I insert the sentence "I eat" in "sw"
    And I insert the sentence "I eat" in "sw"
    Then the write should report "taken"
    And the registry should hold 1 row for "sw"
    When I insert the sentence "I eat" in "fr"
    Then the write should return the sentence "I eat"
    And the registry should hold 1 row for "fr"

  Scenario: Which rows exist, in any language, is one question (Git Issue #57)
    Given the sentence "I eat" in "sw"
    And the sentence "Je mange" in "fr"
    When I ask which exist of "I eat" in "sw" and "Je mange" in "fr", with 1500 unknown ids
    Then exactly those 2 should exist

  Scenario: An unknown language is refused and registers nothing
    When I insert the sentence "I eat" in "zz"
    Then the write should report "no-language"
    And the registry should hold 0 rows for "zz"

  Scenario: Updating changes the text, touches the registry row and keeps its key
    Given the sentence "I eat" in "sw"
    When I rename the sentence "I eat" in "sw" to "I run"
    Then the write should return the sentence "I run"
    And the sentence "I run" in "sw" should have the live registry key "sw.sentence.i-eat"
    And the registry text of the sentence "I run" in "sw" should be "I run"

  Scenario: Renaming to a taken text is refused and changes nothing
    Given the sentence "I eat" in "sw"
    And the sentence "I run" in "sw"
    When I rename the sentence "I run" in "sw" to "I eat"
    Then the write should report "taken"
    And the registry text of the sentence "I run" in "sw" should be "I run"

  Scenario: An empty update returns the sentence unchanged
    Given the sentence "I eat" in "sw"
    When I update the sentence "I eat" in "sw" with nothing
    Then the write should return the sentence "I eat"

  Scenario: Changing the gloss touches the registry row and its content fingerprint
    Given the sentence "I eat" in "sw"
    When I set the gloss of the sentence "I eat" in "sw" to "I am eating"
    Then the write should return the sentence "I eat"
    And the sentence "I eat" in "sw" should have the gloss "I am eating"
    And the content fingerprint of the sentence "I eat" in "sw" should have changed

  Scenario: Updating or deleting an unknown sentence reports not-found
    When I rename an unknown sentence
    Then the write should report "not-found"
    When I delete an unknown sentence
    Then the write should report "not-found"

  Scenario: Deleting retires the registry row and keeps the key reserved
    Given the sentence "I eat" in "sw"
    When I delete the sentence "I eat" in "sw"
    Then the write should return the sentence "I eat"
    And the sentences of "sw" should be ""
    And the registry row of the deleted sentence should be retired
    When I insert the sentence "I eat" in "sw"
    Then the sentence "I eat" in "sw" should have the live registry key "sw.sentence.i-eat-2"

  Scenario: A referenced sentence is refused and left intact
    Given the sentence "I eat" in "sw"
    And the apps feature says the sentence "I eat" in "sw" is referenced
    When I delete the sentence "I eat" in "sw"
    Then the write should report 1 referencing content
    And the sentences of "sw" should be "I eat"
    And the sentence "I eat" in "sw" should have the live registry key "sw.sentence.i-eat"

  Scenario: Syllables are counted per language
    Given the sentence "I eat" in "sw"
    And the sentence "I run" in "sw"
    And the sentence "I eat" in "fr"
    Then "sw" should count 2 sentences
    And "fr" should count 1 sentence

  Scenario Outline: A write whose registry call fails changes nothing
    Given the sentence "I eat" in "sw"
    And the registry will fail after "<call>"
    When I try to "<operation>"
    Then the operation should have failed
    And the sentences and the registry should be unchanged

    Examples:
      | call     | operation        |
      | register | create a sentence |
      | touch    | rename a sentence |
      | retire   | delete a sentence |
