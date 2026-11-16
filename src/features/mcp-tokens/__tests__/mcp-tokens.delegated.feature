Feature: Tokens issued on behalf of an MCP token, and verifying pasted tokens
  The Claude connector (spec 025) issues OAuth access tokens bound to an MCP token. The MCP endpoint's resolver maps such
  a delegated token to its MCP token and then treats it exactly like that token. The REST resolver has no delegated port.

  Background:
    Given the allowlist has "ed@example.org" as "user" and "con@example.org" as "contributor"
    And "ed@example.org" owns the "edit" token "t-ed" with the raw value "crmcp_ed-secret"
    And "con@example.org" owns the "edit" token "t-con" with the raw value "crmcp_con-secret"
    And the delegated token "crmcpat_one" stands for "t-ed" and "crmcpat_two" stands for "t-con"

  Scenario: A delegated token resolves to its MCP token's principal, role capped as for the token itself
    Then the delegated resolver should resolve "crmcpat_one" to the token "t-ed" with permission "edit" and role "user"
    And the delegated resolver should resolve "crmcpat_two" to the token "t-con" with permission "edit" and role "contributor"
    And the delegated resolver should still resolve "crmcp_ed-secret" to the token "t-ed" with permission "edit" and role "user"

  Scenario: A delegated token of a deleted token, of a removed owner, or unknown, resolves to nothing
    When the token "t-ed" is deleted
    And "con@example.org" is removed from the allowlist
    Then the delegated resolver should resolve "crmcpat_one" to nothing
    And the delegated resolver should resolve "crmcpat_two" to nothing
    And the delegated resolver should resolve "crmcpat_unknown" to nothing

  Scenario: Without the delegated port such tokens are refused
    Then the plain resolver should resolve "crmcpat_one" to nothing
    And the plain resolver should resolve "crmcp_ed-secret" to the token "t-ed"

  Scenario: Verifying a pasted token and checking a token is still active
    Then verifying "crmcp_ed-secret" should give the token "t-ed"
    And verifying "crmcp_unknown" should give nothing
    And verifying "crmcpat_one" should give nothing
    And the token "t-ed" should be active
    When the token "t-ed" is deleted
    And "con@example.org" is removed from the allowlist
    Then the token "t-ed" should not be active
    And the token "t-con" should not be active
    And verifying "crmcp_con-secret" should give nothing
