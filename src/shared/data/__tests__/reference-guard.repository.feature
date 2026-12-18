Feature: Atomic delete guards and reference saves (spec 019, research R6a; Git Issue #114)
  A word, grapheme, sound, syllable or sentence that a live content version references cannot be deleted, and a
  content save that references an item that was just deleted is refused. The count and the reference locks run inside
  the writes' own transactions (Postgres) or under the shared keyed lock (mocks), so the two never both succeed.

  Background:
    Given the repositories of the data source, freshly seeded

  Scenario Outline: A referenced <kind> is refused and left intact, with its registry row live
    Given a content version references the <kind> "<name>"
    When I delete the <kind> "<name>"
    Then the delete should report 1 referencing content
    And the <kind> "<name>" should still exist
    And its registry row should be live

  Examples:
    | kind     | name        |
    | word     | cat         |
    | grapheme | c           |
    | sound    | c           |
    | syllable | ba          |
    | sentence | the cat sat |

  Scenario: Deleting the grapheme of a referenced sound is refused too
    Given a content version references the sound "c"
    When I delete the grapheme "c"
    Then the delete should report 1 referencing content

  Scenario: Once the reference is replaced the delete goes through and retires the registry row
    Given a content version references the word "cat"
    And a newer content version references nothing
    When I delete the word "cat"
    Then the delete should succeed
    And its registry row should be retired

  Scenario Outline: A save that references a deleted <kind> is refused and stores nothing
    Given the <kind> "<name>" is deleted
    When I save a content version that references the <kind> "<name>"
    Then the save should be refused as references gone
    And the content should have no content version for the reference

  Examples:
    | kind     | name        |
    | word     | cat         |
    | syllable | ba          |
    | sentence | the cat sat |

  Scenario Outline: A delete of a <kind> racing a save: exactly one of the two wins, 25 times
    When the <kind> "<name>" is deleted while a content version references it, 25 times
    Then in every round either the delete was refused and the save stored, or the delete succeeded and the save was refused

  Examples:
    | kind     | name        |
    | word     | cat         |
    | syllable | ba          |
    | sentence | the cat sat |
