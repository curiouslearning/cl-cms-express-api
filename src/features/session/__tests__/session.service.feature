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

  Scenario: A session from before the user's current allowlist entry no longer resolves (CLT-185)
    Given "amy@example.org" has signed in by email
    When the allowlist entry of "amy@example.org" is added again after that session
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

  Scenario Outline: A reviewer has no permission (Git Issue #61)
    Then who-am-I for a caller with the role "<role>" should report no permission

    Examples:
      | role           |
      | asset-reviewer |
      | game-reviewer  |

  Scenario Outline: Only an admin adds reviewers, and only where reviewer accounts are switched on (Git Issue #61)
    Then with reviewer accounts switched <state>, who-am-I for the role "<role>" should say adding reviewers is <answer>

    Examples:
      | state | role           | answer |
      | on    | admin          | true   |
      | off   | admin          | false  |
      | on    | user           | false  |
      | on    | asset-reviewer | false  |

  Scenario Outline: Staff use review assignments, and only where the review flow is switched on (Git Issue #62)
    Then with reviewer accounts switched <state>, who-am-I for the role "<role>" should say using review assignments is <answer>

    Examples:
      | state | role           | answer |
      | on    | admin          | true   |
      | on    | user           | true   |
      | on    | contributor    | true   |
      | on    | asset-reviewer | false  |
      | on    | game-reviewer  | false  |
      | off   | admin          | false  |
      | off   | contributor    | false  |

  Scenario: Reporting an anonymous caller
    Then an anonymous caller should be reported as signed out with provider "mock"

  Scenario: A verified Firebase identity on the allowlist gets a session with its name and picture (spec 012)
    Given Firebase sign-in, whose verifier accepts the token "good" as "amy@example.org" named "Amy Example"
    When the token "good" signs in
    Then who-am-I for that session should report "amy@example.org" named "Amy Example" with the picture "https://example.org/amy.png"

  Scenario: A verified Firebase identity that is not allowlisted is forbidden
    Given Firebase sign-in, whose verifier accepts the token "good" as "stranger@example.org" named "Stranger"
    When the token "good" signs in
    Then a ForbiddenError should be raised

  Scenario: A token the verifier rejects never reaches the allowlist
    Given Firebase sign-in, whose verifier accepts the token "good" as "amy@example.org" named "Amy Example"
    When the token "forged" signs in
    Then an UnauthorizedError should be raised

  Scenario: Firebase sign-in replaces the previous session
    Given Firebase sign-in, whose verifier accepts the token "good" as "amy@example.org" named "Amy Example"
    And "boss@example.org" has signed in by email
    When the token "good" signs in with the previous session
    Then the previous session should no longer resolve

  Scenario: Firebase reports its web config to anonymous callers
    Given Firebase sign-in, whose verifier accepts the token "good" as "amy@example.org" named "Amy Example"
    Then an anonymous caller should be reported as signed out with the Firebase config of project "cms-test"

  Scenario: Firebase sign-in cannot be set up without its settings
    Then creating a Firebase sign-in service without settings should fail

  Scenario: A sign-in stores an end 14 days ahead, and an unused session ends then (spec 070)
    When "amy@example.org" signs in by email
    Then the session should end 14 days after now
    When 14 days pass
    Then the session should no longer resolve
    And the stored session should be gone

  Scenario: A session used on day 13 is renewed for 14 days from that use (spec 070)
    Given "amy@example.org" has signed in by email
    When 13 days pass
    And the session is renewed
    Then the renewal should report true
    And the session should end 14 days after now
    When 13 days pass
    Then the session should resolve to "amy@example.org" with role "user"

  Scenario: A session renewed within the last hour is not written again (spec 070)
    Given "amy@example.org" has signed in by email
    When 59 minutes pass
    And the session is renewed
    Then the renewal should report false
    When 2 minutes pass
    And the session is renewed
    Then the renewal should report true

  Scenario: An ended session is not renewed and is deleted (spec 070)
    Given "amy@example.org" has signed in by email
    When 14 days pass
    And the session is renewed
    Then the renewal should report false
    And the stored session should be gone

  Scenario: A removed user's session is not renewed (spec 070)
    Given "amy@example.org" has signed in by email
    When 2 hours pass
    And "amy@example.org" is removed from the allowlist
    And the session is renewed
    Then the renewal should report false

  Scenario: A session without a stored end ends 14 days after it was created (spec 070)
    Given a session of "amy@example.org" without a stored end, created 13 days ago
    Then the session should resolve to "amy@example.org" with role "user"
    When 1 day passes
    Then the session should no longer resolve
