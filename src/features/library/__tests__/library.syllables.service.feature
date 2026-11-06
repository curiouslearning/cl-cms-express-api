Feature: Syllable service (spec 019)
  The service maps the repository's atomic outcomes to the API's errors.

  Scenario: Deleting a referenced syllable is refused as REFERENCED and nothing is removed
    Given the syllable "ba" in "sw" is referenced by 2 contents
    When I try to delete the syllable "ba"
    Then a "ReferencedError" should be raised
    And the syllable "ba" in "sw" should still exist with a live registry row

  Scenario: An unreferenced syllable is deleted and its audio key is returned
    Given the syllable "ba" in "sw" is referenced by 0 contents
    When I delete the syllable "ba"
    Then the syllable "ba" in "sw" should be gone
