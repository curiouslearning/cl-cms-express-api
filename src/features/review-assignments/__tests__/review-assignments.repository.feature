Feature: Review assignment repository (Git Issue #62)
  An assignment is stored with all its checks; what was answered is counted from them. Mock and Postgres
  implementations both pass these scenarios. A check is written "w1" for the text of w1 and "w1/s1" for a recording
  (s1 is a letter's sound, "-" any other asset's recording).

  Background:
    Given a review assignment repository, and the language "gone" that was deleted

  Scenario: An assignment is read back as it was stored, its checks in order
    When "a1" is assigned to "ann" in "sw" with the checks "w1, w1/-, g1, g1/s2, g1/s1"
    Then the assignment "a1" should be found as it was stored
    And the checks of "a1" should be "w1, w1/-, g1, g1/s2, g1/s1"
    And there should be no assignment "a9", and no checks of it

  Scenario: An assignment is not stored for a language that is gone
    When "a1" is assigned to "ann" in "gone" with the checks "w1"
    Then it should report "no-language"
    And there should be no assignment "a1", and no checks of it

  Scenario: More checks than one statement takes are all stored
    When "a1" is assigned to "ann" in "sw" with 2500 checks
    Then the progress of "a1" should be 0 of 2500, 0 with a problem

  Scenario: The list is newest first, narrowed by language and by reviewer
    When "a1" is assigned to "ann" in "sw" with the checks "w1"
    And "a2" is assigned to "bob" in "sw" with the checks "w1"
    And "a3" is assigned to "ann" in "ha" with the checks "h1"
    Then the assignments should be "a3, a2, a1"
    And the assignments in "sw" should be "a2, a1"
    And the assignments of "ann" should be "a3, a1"
    And the assignments of "ann" in "sw" should be "a1"

  Scenario: Progress counts assets with every check answered, and assets with a problem
    Given "a1" is assigned to "ann" in "sw" with the checks "w1, w1/-, w2, w3"
    And "a2" is assigned to "ann" in "sw" with the checks "w1"
    Then the progress of "a1" should be 0 of 3, 0 with a problem
    When "ann" answers "w1" of "a1" with "problem"
    Then the progress of "a1" should be 0 of 3, 1 with a problem
    When "ann" answers "w1/-" of "a1" with "problem"
    And "ann" answers "w2" of "a1" with "skipped"
    Then the progress of "a1" should be 2 of 3, 1 with a problem
    And the progress of "a2" should be 0 of 1, 0 with a problem

  Scenario: An answer is kept as it was given, and a new one takes its place
    Given "a1" is assigned to "ann" in "sw" with the checks "w1, w1/-"
    When "ann" answers "w1/-" of "a1" with "problem"
    Then the check "w1/-" of "a1" should hold that answer
    When "ann" answers "w1/-" of "a1" with "ok"
    Then the check "w1/-" of "a1" should hold that answer
    And the check "w1" of "a1" should be open

  Scenario: An answer is undone with its unit
    Given "a1" is assigned to "ann" in "sw" with the checks "w1"
    When "ann" answers "w1" of "a1" with "ok" in a unit that fails
    Then the check "w1" of "a1" should be open
    When "ann" answers "w1" of "a1" with "problem"
    And "ann" answers "w1" of "a1" with "ok" in a unit that fails
    Then the check "w1" of "a1" should be answered "problem"

  Scenario: A skipped check can be answered; an answer that set a state cannot be skipped
    Given "a1" is assigned to "ann" in "sw" with the checks "w1, w2"
    When "ann" answers "w1" of "a1" with "skipped"
    And "ann" answers "w1" of "a1" with "skipped"
    And "ann" answers "w1" of "a1" with "ok"
    Then it should report "answered"
    When "ann" answers "w1" of "a1" with "skipped"
    Then it should report "state-set"
    When "ann" answers "w2" of "a1" with "problem"
    And "ann" answers "w2" of "a1" with "skipped"
    Then it should report "state-set"
    And the check "w1" of "a1" should be answered "ok"
    And the check "w2" of "a1" should be answered "problem"

  Scenario: Only the reviewer the assignment has now answers it
    Given "a1" is assigned to "ann" in "sw" with the checks "w1"
    When "bob" answers "w1" of "a1" with "ok"
    Then it should report "not-reviewer"
    When the reviewer of "a1" is changed to "bob"
    Then it should report "updated"
    When "ann" answers "w1" of "a1" with "ok"
    Then it should report "not-reviewer"
    And the check "w1" of "a1" should be open
    When "bob" answers "w1" of "a1" with "ok"
    Then it should report "answered"

  Scenario: What is not there takes no answer and no change
    Given "a1" is assigned to "ann" in "sw" with the checks "w1"
    And "a2" is assigned to "ann" in "sw" with the checks "w2"
    When "ann" answers "w1" of "a9" with "ok"
    Then it should report "not-found"
    When "ann" answers the check "w2" of "a2" as one of "a1"
    Then it should report "not-found"
    And the check "w2" of "a2" should be open
    When the reviewer of "a9" is changed to "bob"
    Then it should report "not-found"

  Scenario: A cancelled assignment keeps its answers and takes no more, nor a change
    Given "a1" is assigned to "ann" in "sw" with the checks "w1, w2"
    When "ann" answers "w1" of "a1" with "ok"
    And "a1" is cancelled
    Then it should report "updated"
    When "ann" answers "w2" of "a1" with "ok"
    Then it should report "cancelled"
    When the reviewer of "a1" is changed to "bob"
    Then it should report "cancelled"
    When "a1" is cancelled
    Then it should report "cancelled"
    And the progress of "a1" should be 1 of 2, 0 with a problem
    And the assignment "a1" should be cancelled by "ed@example.org", its reviewer still "ann"

  Scenario: An assignment with every check answered is not cancelled, and still takes another change
    Given "a1" is assigned to "ann" in "sw" with the checks "w1, w2"
    When "ann" answers "w1" of "a1" with "skipped"
    And "ann" answers "w2" of "a1" with "ok"
    And "a1" is cancelled
    Then it should report "done"
    When the reviewer of "a1" is changed to "bob"
    Then it should report "updated"

  Scenario: An answer that was stored since the check was read is not stored again; another one is, and so is one given again
    Given "a1" is assigned to "ann" in "sw" with the checks "w1"
    When "ann" answers "w1" of "a1" with "ok"
    And "ann" answers "w1" of "a1" with "ok", having read it while it was open
    Then it should report "repeated"
    When "ann" answers "w1" of "a1" with "problem", having read it while it was open
    Then it should report "answered"
    When "ann" answers "w1" of "a1" with "problem"
    Then it should report "answered"
