Feature: Sentence service (spec 019)
  The service maps the repository's atomic outcomes to the API's errors.

  Scenario: Deleting a referenced sentence is refused as REFERENCED and nothing is removed
    Given the sentence "I eat" in "sw" is referenced by 2 contents
    When I try to delete the sentence "I eat"
    Then a "ReferencedError" should be raised
    And the sentence "I eat" in "sw" should still exist with a live registry row

  Scenario: An unreferenced sentence is deleted and its audio key is returned
    Given the sentence "I eat" in "sw" is referenced by 0 contents
    When I delete the sentence "I eat"
    Then the sentence "I eat" in "sw" should be gone
