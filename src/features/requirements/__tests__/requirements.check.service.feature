Feature: Checking a language against a game's requirements (CLT-129 POC)
  A rule counts the library items of one type that match its filter. It is met when enough of them pass every
  blocking validation; items that fail any validation are listed. "Audio required" takes the library's own audio
  state as it is (for a letter: every one of its sounds is recorded); the library's scenarios cover that rule.

  Scenario: Too few items is blocking
    Given a rule needing 3 grapheme items
    And the rule requires audio as blocking
    And 2 grapheme items with audio
    When the rule is checked
    Then the rule should be "blocking" with 2 matching, 2 passing and 1 short
    And 0 items should be listed as failing

  Scenario: Enough items that all pass is complete
    Given a rule needing 2 grapheme items
    And the rule requires audio as blocking
    And 2 grapheme items with audio
    When the rule is checked
    Then the rule should be "complete" with 2 matching, 2 passing and 0 short

  Scenario: Items without audio do not count, and are listed
    Given a rule needing 3 word items
    And the rule requires audio as blocking
    And 2 word items with audio
    And 2 word items without audio
    When the rule is checked
    Then the rule should be "blocking" with 4 matching, 2 passing and 1 short
    And 2 items should be listed as failing

  Scenario: Failing items beyond the minimum make the rule "warnings"
    Given a rule needing 2 word items
    And the rule requires audio as blocking
    And 2 word items with audio
    And 1 word item without audio
    When the rule is checked
    Then the rule should be "warnings" with 3 matching, 2 passing and 0 short
    And 1 item should be listed as failing

  Scenario: A warning validation still counts the item
    Given a rule needing 1 word items
    And the rule allows at most 3 characters as warning
    And a word item "elephant" with audio
    When the rule is checked
    Then the rule should be "warnings" with 1 matching, 1 passing and 0 short
    And 1 item should be listed as failing

  Scenario: With every item required, every matching item must pass
    Given a rule needing 1 word items
    And every matching item must pass
    And the rule requires audio as blocking
    And 3 word items with audio
    And 1 word item without audio
    When the rule is checked
    Then the rule should be "blocking" with 4 matching, 3 passing and 1 short
    And the rule should need 4

  Scenario: With every item required, the minimum count is still a floor
    Given a rule needing 2 word items
    And every matching item must pass
    When the rule is checked
    Then the rule should be "blocking" with 0 matching, 0 passing and 2 short

  Scenario: The longest text counts characters as a reader sees them
    Given a rule needing 1 word items
    And the rule allows at most 5 characters as warning
    And a word item "पुस्तकालय" with audio
    And a word item "elephant" with audio
    When the rule is checked
    Then the item "पुस्तकालय" should pass every check
    And the item "elephant" should fail "maxTextLength" measured at 8

  Scenario Outline: Stones count a word's segments, and a word not split yet fails
    Given a rule needing 1 word items
    And the rule allows at most 3 stones as blocking
    And a word item "<word>" split into <stones> stones
    When the rule is checked
    Then the rule should be "<status>" with 1 matching, <passing> passing and <short> short

    Examples:
      | word | stones | passing | short | status   |
      | ella | 3      | 1       | 0     | complete |
      | ship | 4      | 0       | 1     | blocking |
      | xyz  | 0      | 0       | 1     | blocking |

  Scenario Outline: The overall status is the worst rule status
    Then the overall status of "<statuses>" should be "<overall>"

    Examples:
      | statuses                     | overall  |
      |                              | complete |
      | complete, complete           | complete |
      | complete, warnings           | warnings |
      | warnings, blocking, complete | blocking |
