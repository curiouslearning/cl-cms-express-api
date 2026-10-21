Feature: Firebase ID token verification
  Firebase only proves who the caller is (spec 012). A token is accepted only when Google signed it for this project
  (and tenant), it is current, and it carries a verified email from a Google sign-in. Keys are generated locally and
  served by a fake key document; the clock is fixed.

  Background:
    Given Google publishes its signing keys
    And a Firebase verifier for the project without a tenant

  Scenario: A valid token gives the caller's identity
    When a valid token for "Amy@Example.org" is verified
    Then the identity should be "amy@example.org" with uid "uid-123", name "Amy Example" and picture "https://example.org/amy.png"

  Scenario: Name and picture are optional
    When a token for "amy@example.org" with no name and no picture is verified
    Then the identity should have no name and no picture

  Scenario Outline: A token is still accepted within the 60-second clock tolerance
    When a token for "amy@example.org" with <change> is verified
    Then the identity should be "amy@example.org"

    Examples:
      | change                          |
      | an expiry 59 seconds ago        |
      | an issue time 59 seconds ahead  |
      | an auth time 59 seconds ahead   |

  Scenario Outline: Anything but a valid, verified Google identity for this project is rejected
    When a token for "amy@example.org" with <change> is verified
    Then it should be rejected as unauthenticated

    Examples:
      | change                              |
      | an expiry 61 seconds ago            |
      | an issue time 61 seconds ahead      |
      | an auth time 61 seconds ahead       |
      | no expiry                           |
      | no issue time                       |
      | no auth time                        |
      | the issuer of another project       |
      | the audience of another project     |
      | an audience list with the project   |
      | an empty subject                    |
      | no subject                          |
      | a subject of 129 characters         |
      | no email                            |
      | an empty email                      |
      | an unverified email                 |
      | an email verification flag "true"   |
      | no email verification flag          |
      | the sign-in provider "password"     |
      | no firebase claim                   |
      | the tenant "cms-abc12"              |
      | a foreign signature                 |
      | the algorithm HS256                 |
      | the algorithm none                  |
      | an unknown key id                   |
      | no key id                           |

  Scenario Outline: Text that is not a JWT is rejected
    When the token "<token>" is verified
    Then it should be rejected as unauthenticated

    Examples:
      | token                 |
      | not-a-token           |
      | a.b.c                 |
      | eyJhbGciOiJSUzI1NiJ9  |

  Scenario Outline: With a tenant, only tokens of that tenant are accepted
    Given a Firebase verifier for the project with the tenant "cms-abc12"
    When a token for "amy@example.org" with <change> is verified
    Then the outcome should be <outcome>

    Examples:
      | change                    | outcome         |
      | the tenant "cms-abc12"    | accepted        |
      | the tenant "other-x1y2z"  | unauthenticated |
      | no tenant                 | unauthenticated |

  Scenario: Keys are fetched once and kept for the max-age Google sends
    Given Google publishes its signing keys with "public, max-age=600"
    When a valid token for "amy@example.org" is verified
    And 599 seconds pass
    And a valid token for "amy@example.org" is verified
    Then the keys should have been fetched 1 time
    When 2 seconds pass
    And a valid token for "amy@example.org" is verified
    Then the keys should have been fetched 2 times

  Scenario: Without a max-age, keys are kept for one hour
    Given Google publishes its signing keys with no cache header
    When a valid token for "amy@example.org" is verified
    And 3599 seconds pass
    And a valid token for "amy@example.org" is verified
    Then the keys should have been fetched 1 time
    When 2 seconds pass
    And a valid token for "amy@example.org" is verified
    Then the keys should have been fetched 2 times

  Scenario: Concurrent verifications share one fetch
    When 3 valid tokens for "amy@example.org" are verified at the same time
    Then all of them should be accepted
    And the keys should have been fetched 1 time

  Scenario: An unknown key id refetches the keys at most once a minute
    When a valid token for "amy@example.org" is verified
    And 30 seconds pass
    And a token for "amy@example.org" with an unknown key id is verified
    Then it should be rejected as unauthenticated
    And the keys should have been fetched 1 time
    When 31 seconds pass
    And a token for "amy@example.org" with an unknown key id is verified
    Then it should be rejected as unauthenticated
    And the keys should have been fetched 2 times

  Scenario: A rotated key is picked up when a token names it
    When a valid token for "amy@example.org" is verified
    And 61 seconds pass
    And Google rotates to the key "google-test-key-2"
    And a valid token for "amy@example.org" signed with "google-test-key-2" is verified
    Then the identity should be "amy@example.org"
    And the keys should have been fetched 2 times

  Scenario Outline: When Google's keys cannot be fetched the service is unavailable, not the token invalid
    Given Google's key document <failure>
    When a valid token for "amy@example.org" is verified
    Then a ServiceUnavailableError should be raised

    Examples:
      | failure                         |
      | cannot be reached               |
      | answers HTTP 500                |
      | is a list                       |
      | holds a number instead of a key |
      | holds text that is not a key    |

  Scenario: During a Google outage the last keys stay usable for a while, and fetches back off (QA 012)
    Given Google publishes its signing keys with "public, max-age=600"
    When a valid token for "amy@example.org" is verified
    And 601 seconds pass
    And Google's key document cannot be reached
    And a valid token for "amy@example.org" is verified
    Then the identity should be "amy@example.org"
    And the keys should have been fetched 2 times
    When 30 seconds pass
    And a valid token for "amy@example.org" is verified
    Then the identity should be "amy@example.org"
    And the keys should have been fetched 2 times
    When 31 seconds pass
    And a valid token for "amy@example.org" is verified
    Then the identity should be "amy@example.org"
    And the keys should have been fetched 3 times

  Scenario: Past the grace period the outage makes sign-in unavailable (QA 012)
    Given Google publishes its signing keys with "public, max-age=600"
    When a valid token for "amy@example.org" is verified
    And Google's key document cannot be reached
    And 22201 seconds pass
    And a valid token for "amy@example.org" is verified
    Then a ServiceUnavailableError should be raised

  Scenario: Keys that never loaded are not refetched by every request (QA 012)
    Given Google's key document cannot be reached
    When a valid token for "amy@example.org" is verified
    And 30 seconds pass
    And a valid token for "amy@example.org" is verified
    Then a ServiceUnavailableError should be raised
    And the keys should have been fetched 1 time

  Scenario: A key of the wrong type is a server fault, not a bad token (QA 012)
    Given Google's key document holds an EC key as the default key
    When a valid token for "amy@example.org" is verified
    Then a server error other than UnauthorizedError should be raised

  Scenario: Google's X.509 certificates are read as public keys
    Given Google's key document holds the test certificate as "cert-1"
    Then the key "cert-1" should be an RSA public key
