Feature: Learners service
  Business rules for learners, independent of HTTP and the database

  Scenario: Creating a learner assigns an id and a creation timestamp
    Given the clock reads "2026-01-15T09:30:00.000Z"
    And the next generated id is "learner-1"
    When I create a learner named "Ada Lovelace" with email "ada@example.com"
    Then the created learner should have id "learner-1"
    And the created learner should have been created at "2026-01-15T09:30:00.000Z"

  Scenario: Email addresses must be unique
    Given a learner with email "ada@example.com" is already stored
    When I try to create a learner named "Ada" with email "ada@example.com"
    Then a "ConflictError" should be raised

  Scenario: Removing a learner that does not exist
    When I try to remove the learner "missing-id"
    Then a "NotFoundError" should be raised
