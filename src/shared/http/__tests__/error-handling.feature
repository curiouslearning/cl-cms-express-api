Feature: HTTP error handling
  All errors are returned as a consistent JSON envelope

  Scenario: Requesting an unknown route
    When I send a GET request to "/does-not-exist"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: Sending malformed JSON
    When I POST the raw body "{not json" to "/api/session"
    Then the response status should be 400
    And the error code should be "MALFORMED_JSON"

  Scenario: A body over 100 kB is rejected with 413 in the error envelope
    When I POST a JSON body of 101 kB to "/api/session"
    Then the response status should be 413
    And the error code should be "PAYLOAD_TOO_LARGE"

  Scenario: An unsupported charset is rejected with 415
    When I POST the raw body "{}" to "/api/session" with content type "application/json; charset=latin1"
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"

  Scenario: A corrupt gzip body is rejected with 400, not 500
    When I POST a corrupt gzip body to "/api/session"
    Then the response status should be 400
    And the error code should be "MALFORMED_BODY"

  Scenario: A gzip body followed by trailing garbage is rejected with 400
    When I POST a gzip body followed by trailing bytes to "/api/session"
    Then the response status should be 400
    And the error code should be "MALFORMED_BODY"

  Scenario: An untyped 4xx error that is safe to expose maps to 400
    When a route fails with status 400 and expose true and no type
    Then the response status should be 400
    And the error code should be "MALFORMED_BODY"

  Scenario: A body reader size error maps to 400
    When a route fails with status 400 and expose true and type "request.size.invalid"
    Then the response status should be 400
    And the error code should be "MALFORMED_BODY"

  Scenario: An aborted request body maps to 400
    When a route fails with status 400 and expose true and type "request.aborted"
    Then the response status should be 400
    And the error code should be "MALFORMED_BODY"

  Scenario: A 5xx error still maps to 500
    When a route fails with status 500 and expose false and no type
    Then the response status should be 500
    And the error code should be "INTERNAL_ERROR"

  Scenario: A 4xx error that is not exposed still maps to 500
    When a route fails with status 400 and expose false and no type
    Then the response status should be 500
    And the error code should be "INTERNAL_ERROR"

  Scenario: An exposed 403 from other middleware keeps its status
    When a route fails with status 403 and expose true and no type
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario: An exposed 400 with an unrelated type is a generic bad request
    When a route fails with status 400 and expose true and type "something.else"
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"

  Scenario: An AppError with a 4xx status keeps its own code and status
    When a route fails with a ConflictError
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario: An OAuth error is answered in the OAuth body, not the envelope
    When a route fails with an OAuth "invalid_grant" error of status 400 saying "The code was already used"
    Then the response status should be 400
    And the response body should be exactly the OAuth error "invalid_grant" with "The code was already used"
