Feature: The MCP registry is wired into the app

  Scenario: A probe tool is listed and callable for a real minted token
    Given a probe tool "probe_echo" that requires "read" and echoes its input
    And an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool names should be "probe_echo"
    When I call the tool "probe_echo" with {"text":"hi"}
    Then the result is not an error
    And the result "echoed.text" equals "hi"
    And the result "owner" equals "admin@curiouslearning.org"

  Scenario: An upload token lists only the tools it may call
    Given a probe tool "probe_read" that requires "read" and echoes its input
    And a probe tool "probe_write" that requires "edit" and echoes its input
    And an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tool names should be "probe_read"
    When I call the tool "probe_write" with {}
    Then the result is an error "FORBIDDEN"

  Scenario: A token for a removed user authenticates to nothing
    Given a probe tool "probe_echo" that requires "read" and echoes its input
    And an "edit" token owned by an "admin"
    And the token's owner is removed
    Then the token should authenticate to nothing

  Scenario: A NUL in a tool's input is refused before the tool runs, and nothing is stored (Git Issue #149)
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_create" with {"code":"zz-nul","displayName":"x\u0000y"}
    Then the result is an error "VALIDATION"
    And the error message should include "The input contains the NUL character (U+0000), which text cannot hold. Fix the input"
    And the error details should include "displayName"
    When I call the tool "languages_get" with {"code":"zz-nul"}
    Then the result is an error "NOT_FOUND"
