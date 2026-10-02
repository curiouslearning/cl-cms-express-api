Feature: Resolving who is calling
  Credentials are checked by an ordered list of strategies. The first strategy that recognises
  the request decides; an invalid credential is never retried with another strategy.

  Scenario: The first strategy that recognises the request decides
    Given a strategy that does not recognise the request
    And a strategy that recognises "editor@curiouslearning.org" as a user over a session
    And a strategy that recognises "admin@curiouslearning.org" as an admin over a session
    When the caller is resolved
    Then the caller should be "editor@curiouslearning.org" with role "user" over a "session"

  Scenario: A strategy that rejects its credential answers 401
    Given a strategy that rejects the credential
    And a strategy that recognises "admin@curiouslearning.org" as an admin over a session
    When a protected route is called
    Then the response status should be 401

  Scenario: No credential answers 401
    Given a strategy that does not recognise the request
    When a protected route is called
    Then the response status should be 401

  Scenario: A bearer credential is refused on a session-only route
    Given a strategy that recognises "editor@curiouslearning.org" as a user over a bearer token
    When a session-only route is called
    Then the response status should be 403
    And the error message should mention "requires a signed-in session"

  Scenario: A session credential may use a session-only route
    Given a strategy that recognises "editor@curiouslearning.org" as a user over a session
    When a session-only route is called
    Then the response status should be 200
