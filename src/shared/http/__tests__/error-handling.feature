Feature: HTTP error handling
  All errors are returned as a consistent JSON envelope

  Scenario: Requesting an unknown route
    When I send a GET request to "/does-not-exist"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: Sending malformed JSON
    When I POST the raw body "{not json" to "/api/learners"
    Then the response status should be 400
    And the error code should be "MALFORMED_JSON"
