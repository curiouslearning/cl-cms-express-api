Feature: MCP tokens service
  Token secrecy rules, independent of HTTP

  Scenario: Only a hash of the token is stored
    Given the next token secret is "0123456789abcdef"
    When "editor@example.org" creates an "upload" token named "Laptop"
    Then the returned token should be "crmcp_0123456789abcdef"
    And the stored token should keep only its SHA-256 hash and last four characters "cdef"

  Scenario: A token ends 90 days after it is created (spec 070)
    Given the clock reads "2026-12-11T09:00:00.000Z"
    When "editor@example.org" creates an "edit" token named "Laptop"
    Then the returned token should end at "2027-03-11T09:00:00.000Z"
    And the stored token should end at "2027-03-11T09:00:00.000Z"

  Scenario: A token without a stored end is listed as ending 90 days after its creation (spec 070)
    Given "editor@example.org" has a token created at "2026-10-01T00:00:00.000Z" without a stored end
    Then the token list of "editor@example.org" should show it ending at "2026-12-30T00:00:00.000Z"

  Scenario: A token ends exactly 90 days after it is created when the clock moves while it is made (issue 142)
    Given the clock reads "2026-12-11T09:00:00.000Z" and moves forward 1 ms each time it is read
    When "editor@example.org" creates an "edit" token named "Laptop"
    Then the returned token should be created at "2026-12-11T09:00:00.000Z" and end at "2027-03-11T09:00:00.000Z"
    And the stored token should end at "2027-03-11T09:00:00.000Z"

  Scenario Outline: A reviewer cannot create a token (Git Issue #61)
    When a caller with the role "<role>" creates an "upload" token
    Then it should be refused and no token stored

    Examples:
      | role           |
      | asset-reviewer |
      | game-reviewer  |
