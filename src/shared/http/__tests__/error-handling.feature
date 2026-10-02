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

  Scenario: A body over 100 kB is rejected with 413 in the error envelope
    When I POST a JSON body of 101 kB to "/api/learners"
    Then the response status should be 413
    And the error code should be "PAYLOAD_TOO_LARGE"

  Scenario: An unsupported charset is rejected with 415
    When I POST the raw body "{}" to "/api/learners" with content type "application/json; charset=latin1"
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"
