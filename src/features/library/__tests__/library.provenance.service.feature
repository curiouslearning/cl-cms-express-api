Feature: What a language's library was when something was made from it (Git Issue #58, R-66)
  A record names a snapshot, which holds every fingerprint, and keeps what no later read could give: the review state of
  each asset used and of the recordings it served, at that moment.

  Background:
    Given a language "en" with the word "w1", the word "w2" and the letter "g1" with the sounds "s1" and "s2"

  Scenario: The record names the snapshot and the assets used, with their states
    Given "w1" is in the state "nativeReviewed"
    When the assets "en.word.w1, en.word.w2" are recorded by "ed@example.org"
    Then the record should name the snapshot "en-snapshot", kept only when asked, by "ed@example.org"
    And the recorded assets should be:
      | key        | state          | changed | recordings |
      | en.word.w1 | nativeReviewed | no      |            |
      | en.word.w2 | notReviewed    | no      |            |

  Scenario: Each served recording has its own version and state; an earlier recording has no part in it
    Given "w1" served the recording "a", in the state "nativeReviewed"
    And "w1" serves the recording "b", in the state "problemFound"
    When the assets "en.word.w1" are recorded by "ed@example.org"
    Then the recorded assets should be:
      | key        | state       | changed | recordings       |
      | en.word.w1 | notReviewed | no      | - v2 problemFound |

  Scenario: A letter has one recording per sound that has one
    Given "g1" serves the recordings "x" for "s1" and "y" for "s2", "y" in the state "aiChecked"
    When the assets "en.grapheme.g1" are recorded by "ed@example.org"
    Then the recorded assets should be:
      | key            | state       | changed | recordings                       |
      | en.grapheme.g1 | notReviewed | no      | s1 v1 notReviewed, s2 v1 aiChecked |

  Scenario: A recording that no version was kept of is not reviewed
    Given "w1" serves a recording that no version was kept of
    When the assets "en.word.w1" are recorded by "ed@example.org"
    Then the recorded assets should be:
      | key        | state       | changed | recordings        |
      | en.word.w1 | notReviewed | no      | - v? notReviewed  |

  Scenario: A state whose asset changed since says so
    Given "w1" is in the state "nativeReviewed"
    And the text of "w1" changed since
    When the assets "en.word.w1" are recorded by "ed@example.org"
    Then the recorded assets should be:
      | key        | state          | changed | recordings |
      | en.word.w1 | nativeReviewed | yes     |            |

  Scenario: Nothing used, no snapshot to keep
    When the assets "" are recorded by "ed@example.org"
    Then the record should name no snapshot and no asset
    And no snapshot should have been taken

  Scenario: An asset deleted since its key was read is left out
    When the assets "en.word.w1, en.word.gone" are recorded by "ed@example.org"
    Then the recorded assets should be:
      | key        | state       | changed | recordings |
      | en.word.w1 | notReviewed | no      |            |
