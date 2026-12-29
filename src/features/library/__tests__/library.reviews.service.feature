Feature: The review state of an asset and of a recording (Git Issue #40, R-61)
  Each asset and each recording version is Not reviewed, AI checked, Native reviewed or Problem found. An entry sets a
  state, comments, or both; the history keeps them all. A token sets AI checked only, never over what a person found.

  Background:
    Given the word "w1" with the recordings "v1" and "v2"

  Scenario: Every state can be set from any other, and the history keeps them, newest first
    Then the state of "w1" should be "notReviewed", never set
    When a person sets "w1" to "nativeReviewed" with the comment "read by a teacher"
    And a person sets "w1" to "problemFound" with the comment "wrong tone"
    And a person sets "w1" to "notReviewed"
    Then the history of "w1" should be "notReviewed, problemFound (wrong tone), nativeReviewed (read by a teacher)"
    And the state of "w1" should be "notReviewed", set now

  Scenario: A comment changes no state
    Given a person sets "w1" to "aiChecked"
    When a person comments "check the plural" on "w1"
    Then the state of "w1" should be "aiChecked", set now
    And the history of "w1" should be "comment (check the plural), aiChecked"

  Scenario: Problem found needs a comment, and an entry needs a state or a comment
    When a person sets "w1" to "problemFound"
    Then it should be refused with 400 naming "comment"
    When a person sends neither for "w1"
    Then it should be refused with 400 naming "state"
    And the history of "w1" should be ""

  Scenario: Each recording has its own state, listed in its asset's history
    When a person sets the recording "v1" to "nativeReviewed"
    And a person sets "w1" to "aiChecked"
    Then the state of the recording "v1" should be "nativeReviewed"
    And the state of the recording "v2" should be "notReviewed"
    And the state of "w1" should be "aiChecked", set now
    And the history of "w1" should be "aiChecked, v1 nativeReviewed"

  Scenario: An edit keeps the state and marks it as changed since; a new review clears the mark
    Given a person sets "w1" to "nativeReviewed"
    When the content of "w1" changes
    Then the state of "w1" should be "nativeReviewed", changed since
    When a person sets "w1" to "nativeReviewed"
    Then the state of "w1" should be "nativeReviewed", set now
    When a person sets "w1" to "notReviewed"
    And the content of "w1" changes
    Then the state of "w1" should be "notReviewed", set now

  Scenario: A recording's state says too when the content of its asset changed since
    Given a person sets the recording "v1" to "nativeReviewed"
    Then the recording "v1" should not be changed since its review
    When the content of "w1" changes
    Then the recording "v1" should be changed since its review
    And the state of the recording "v1" should be "nativeReviewed"
    When a person sets the recording "v1" to "aiChecked"
    Then the recording "v1" should not be changed since its review

  Scenario: An edit that lands between the check of the content and the write shows as changed since
    Given the content of "w1" changes right after it is next read
    When a person sets the recording "v1" to "nativeReviewed"
    Then the recording "v1" should be changed since its review
    Given the content of "w1" changes right after it is next read
    When a person sets "w1" to "nativeReviewed"
    Then the state of "w1" should be "nativeReviewed", changed since

  Scenario Outline: A token sets AI checked only
    When a token sets "w1" to "<state>" with the comment "c"
    Then it should be refused with 403
    And the history of "w1" should be ""

    Examples:
      | state          |
      | notReviewed    |
      | nativeReviewed |
      | problemFound   |

  Scenario Outline: A token does not replace what a person found, of an asset or a recording, but may comment on it
    Given a person sets "w1" to "<state>" with the comment "c"
    And a person sets the recording "v1" to "<state>" with the comment "c"
    When a token sets "w1" to "aiChecked"
    Then it should be refused with 403
    When a token sets the recording "v1" to "aiChecked"
    Then it should be refused with 403
    When a token comments "looks fine" on "w1"
    Then the state of "w1" should be "<state>", set now

    Examples:
      | state          |
      | nativeReviewed |
      | problemFound   |

  Scenario: A token sets AI checked again, and after a person set the asset back; its entries say they are a token's
    When a token sets "w1" to "aiChecked"
    And a token sets "w1" to "aiChecked"
    And a person sets "w1" to "notReviewed"
    And a token sets "w1" to "aiChecked"
    Then the history of "w1" should be "aiChecked, notReviewed, aiChecked, aiChecked"
    And the entries of "w1" should be written "bearer, session, bearer, bearer"

  Scenario: Who wrote an entry is shown only when asked for
    Given a person sets "w1" to "aiChecked"
    Then the author of the entry of "w1" should be "ed@example.org" for an editor and hidden for others

  Scenario: A deleted asset keeps its history, and it and its recordings take no more reviews
    Given a person sets "w1" to "aiChecked"
    When "w1" is deleted
    And a person sets "w1" to "nativeReviewed"
    Then it should be refused with 404
    When a person sets the recording "v1" to "nativeReviewed"
    Then it should be refused with 404
    And the history of "w1" should be "aiChecked"

  Scenario: An asset deleted while its content is checked is not found, whatever marker was sent
    Given "w1" is deleted when its content is next read
    When a person sets "w1" to "aiChecked", having read "before"
    Then it should be refused with 404

  Scenario: What the library does not have, a language deleted meanwhile and a UI text are refused
    When a person sets "w9" to "aiChecked"
    Then it should be refused with 404
    When a person sets the recording "v9" to "aiChecked"
    Then it should be refused with 404
    And the history of "w9" should not be found
    When the language is deleted
    And a person sets "w1" to "aiChecked"
    Then it should be refused with 404
    When a person sets the UI text "u1" to "aiChecked"
    Then it should be refused with 400 naming "id"
