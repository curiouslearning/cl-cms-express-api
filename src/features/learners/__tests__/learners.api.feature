Feature: Learners API
  As a client application
  I want to manage learners over HTTP
  So that learner records are stored and retrievable

  Scenario: Registering a new learner
    When I register a learner named "Ada Lovelace" with email "ADA@example.com"
    Then the response status should be 201
    And the response should contain a learner named "Ada Lovelace" with email "ada@example.com"

  Scenario: Registering a learner with an email that is already taken
    Given a learner named "Ada Lovelace" with email "ada@example.com" exists
    When I register a learner named "Another Ada" with email "ada@example.com"
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario Outline: Rejecting invalid learner details
    When I register a learner named "<name>" with email "<email>"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | name         | email           |
      |              | ada@example.com |
      | Ada Lovelace | not-an-email    |

  Scenario: Listing learners
    Given a learner named "Ada Lovelace" with email "ada@example.com" exists
    And a learner named "Alan Turing" with email "alan@example.com" exists
    When I list all learners
    Then the response status should be 200
    And the response should contain 2 learners

  Scenario: Fetching an existing learner
    Given a learner named "Grace Hopper" with email "grace@example.com" exists
    When I fetch that learner
    Then the response status should be 200
    And the response should contain a learner named "Grace Hopper" with email "grace@example.com"

  Scenario: Fetching a learner that does not exist
    When I fetch the learner with id "3f1c0f8e-2b8a-4c55-9d3e-6a1b2c3d4e5f"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: Deleting a learner
    Given a learner named "Grace Hopper" with email "grace@example.com" exists
    When I delete that learner
    Then the response status should be 204
    And fetching that learner should return 404
