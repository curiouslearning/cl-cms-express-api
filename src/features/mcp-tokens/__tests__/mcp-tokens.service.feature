Feature: MCP tokens service
  Token secrecy rules, independent of HTTP

  Scenario: Only a hash of the token is stored
    Given the next token secret is "0123456789abcdef"
    When "editor@example.org" creates an "upload" token named "Laptop"
    Then the returned token should be "crmcp_0123456789abcdef"
    And the stored token should keep only its SHA-256 hash and last four characters "cdef"
