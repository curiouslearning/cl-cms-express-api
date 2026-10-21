Feature: Session service
  Mock sign-in rules, independent of HTTP

  Background:
    Given the allowlist holds "zed@example.org" as "user", "amy@example.org" as "user" and "boss@example.org" as "admin"

  Scenario: Signing in by email creates a session for that user
    When "Amy@Example.org" signs in by email
    Then the session should resolve to "amy@example.org" with role "user"
    And the session id should be at least 43 characters of base64url

  Scenario: Signing in by role picks the first allowlisted user with that role
    When someone signs in with the role "user"
    Then the session should resolve to "amy@example.org" with role "user"

  Scenario: Signing in again replaces the previous session
    Given "amy@example.org" has signed in by email
    When "boss@example.org" signs in by email with the previous session
    Then the previous session should no longer resolve
    And the session should resolve to "boss@example.org" with role "admin"

  Scenario: Emails that are not allowlisted cannot sign in
    When "stranger@example.org" signs in by email
    Then a ForbiddenError should be raised

  Scenario: Nobody holds the role
    When someone signs in with the role "contributor"
    Then a ForbiddenError should be raised

  Scenario: A removed user's session no longer resolves
    Given "amy@example.org" has signed in by email
    When "amy@example.org" is removed from the allowlist
    Then the session should no longer resolve

  Scenario: Signing out ends the session
    Given "amy@example.org" has signed in by email
    When the session is signed out
    Then the session should no longer resolve

  Scenario: A session reports the name and picture stored with it (spec 012)
    Given a stored session for "amy@example.org" named "Amy Example" with the picture "https://example.org/amy.png"
    Then who-am-I for that session should report "amy@example.org" named "Amy Example" with the picture "https://example.org/amy.png"

  Scenario: A mock sign-in has no name or picture
    When "amy@example.org" signs in by email
    Then who-am-I for that session should report "amy@example.org" with no name and no picture

  Scenario: Reporting an anonymous caller
    Then an anonymous caller should be reported as signed out with provider "mock"
