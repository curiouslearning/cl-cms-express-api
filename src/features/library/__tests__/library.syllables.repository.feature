Feature: Syllable repository (spec 019)
  A syllable and its registry row are written in one transaction: a registry that does its write and then fails
  leaves both unchanged, a taken text leaves no row, and a referenced syllable cannot be deleted. The mock and Postgres
  implementations both pass these scenarios.

  Background:
    Given a library repository for syllables

  Scenario: Inserting registers the syllable with a stable key
    When I insert the syllable "ba" in "sw"
    Then the write should return the syllable "ba"
    And the syllable "ba" in "sw" should have the live registry key "sw.syllable.ba"

  Scenario: A taken text leaves no registry row; another language may use the text
    When I insert the syllable "ba" in "sw"
    And I insert the syllable "ba" in "sw"
    Then the write should report "taken"
    And the registry should hold 1 row for "sw"
    When I insert the syllable "ba" in "fr"
    Then the write should return the syllable "ba"
    And the registry should hold 1 row for "fr"

  Scenario: An unknown language is refused and registers nothing
    When I insert the syllable "ba" in "zz"
    Then the write should report "no-language"
    And the registry should hold 0 rows for "zz"

  Scenario: Updating changes the text, touches the registry row and keeps its key
    Given the syllable "ba" in "sw"
    When I rename the syllable "ba" in "sw" to "bu"
    Then the write should return the syllable "bu"
    And the syllable "bu" in "sw" should have the live registry key "sw.syllable.ba"
    And the registry text of the syllable "bu" in "sw" should be "bu"

  Scenario: Renaming to a taken text is refused and changes nothing
    Given the syllable "ba" in "sw"
    And the syllable "bu" in "sw"
    When I rename the syllable "bu" in "sw" to "ba"
    Then the write should report "taken"
    And the registry text of the syllable "bu" in "sw" should be "bu"

  Scenario: An empty update returns the syllable unchanged
    Given the syllable "ba" in "sw"
    When I update the syllable "ba" in "sw" with nothing
    Then the write should return the syllable "ba"

  Scenario: Updating or deleting an unknown syllable reports not-found
    When I rename an unknown syllable
    Then the write should report "not-found"
    When I delete an unknown syllable
    Then the write should report "not-found"

  Scenario: Deleting retires the registry row and keeps the key reserved
    Given the syllable "ba" in "sw"
    When I delete the syllable "ba" in "sw"
    Then the write should return the syllable "ba"
    And the syllables of "sw" should be ""
    And the registry row of the deleted syllable should be retired
    When I insert the syllable "ba" in "sw"
    Then the syllable "ba" in "sw" should have the live registry key "sw.syllable.ba-2"

  Scenario: A referenced syllable is refused and left intact
    Given the syllable "ba" in "sw"
    And the apps feature says the syllable "ba" in "sw" is referenced
    When I delete the syllable "ba" in "sw"
    Then the write should report 1 referencing content
    And the syllables of "sw" should be "ba"
    And the syllable "ba" in "sw" should have the live registry key "sw.syllable.ba"

  Scenario: Syllables are listed in the shared collation order, whatever the host locale
    Given the syllable "B" in "sw"
    And the syllable "b" in "sw"
    And the syllable "ä" in "sw"
    And the syllable "a" in "sw"
    Then the syllables of "sw" should be "a, ä, b, B"

  Scenario: Syllables are counted per language
    Given the syllable "ba" in "sw"
    And the syllable "bu" in "sw"
    And the syllable "ba" in "fr"
    Then "sw" should count 2 syllables
    And "fr" should count 1 syllable

  Scenario Outline: A write whose registry call fails changes nothing
    Given the syllable "ba" in "sw"
    And the registry will fail after "<call>"
    When I try to "<operation>"
    Then the operation should have failed
    And the syllables and the registry should be unchanged

    Examples:
      | call     | operation        |
      | register | create a syllable |
      | touch    | rename a syllable |
      | retire   | delete a syllable |
