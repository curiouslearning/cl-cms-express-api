Feature: Answering, cancelling and reassigning wait for each other (Git Issue #62, Postgres only)
  An answer's unit holds the assignment to its end, as a change does. The other side is held open by hand at the point
  that matters, so each scenario gives the same answer on every run, and fails on every run if its lock is missing.
  The repositories are wired as the app wires them (src/shared/data/repositories.ts).

  Background:
    Given a fresh database with the assignment "a1" of "ann" in "fr" over the word "w1"

  Scenario: A cancel while the last answer is not yet committed waits, then is refused, as the assignment is done
    Given an answer of "ann" is stored and not yet committed
    When "a1" is cancelled
    Then it should be waiting for the held transaction's lock
    When the held transaction commits
    Then the change should report "done"
    And the word "w1" should be answered, its review stored

  Scenario: The same answer while its first copy is not yet committed waits, then adds no second review
    Given an answer of "ann" is stored and not yet committed
    When "ann" answers
    Then it should be waiting for the held transaction's lock
    When the held transaction commits
    Then the answer should report "repeated"
    And the word "w1" should be answered, its review stored

  Scenario: An answer while a cancel is not yet committed waits, then leaves neither an answer nor a review
    Given a cancel of "a1" is stored and not yet committed
    When "ann" answers
    Then it should be waiting for the held transaction's lock
    When the held transaction commits
    Then the answer should report "cancelled"
    And the word "w1" should not be answered, and no review stored

  Scenario: An answer while the assignment is being given to someone else waits, then leaves neither
    Given a change of the reviewer of "a1" to "bob" is stored and not yet committed
    When "ann" answers
    Then it should be waiting for the held transaction's lock
    When the held transaction commits
    Then the answer should report "not-reviewer"
    And the word "w1" should not be answered, and no review stored

  Scenario: A language deleted while an assignment is made in it waits, then takes it along
    Given making the assignment "a2" in "fr" has locked the language and not yet committed
    When the language "fr" is deleted
    Then it should be waiting for the held transaction's lock
    When the held transaction commits
    Then the assignment "a2" should have been stored
    And no assignment and no check should be left
