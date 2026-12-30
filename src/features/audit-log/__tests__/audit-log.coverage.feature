Feature: Every documented write is recorded in the audit log, or listed with why not (Git Issue #118)
  The writes of the signed-in and session-only mounts are recorded once per request (audit-log.changes.api.feature).
  This keeps it that way: a documented write on a mount that records nothing (a public or token mount) fails until
  it is listed in `NOT_RECORDED` with its reason, and so does a listed operation the contract no longer has.

  Scenario: Every documented write is recorded, or listed with its reason
    Given the contract document "docs/openapi.yaml" and the mounted routes
    Then every documented write on a mount that records nothing should be listed as not recorded
    And every operation listed as not recorded should be a documented write
    And every operation listed as not recorded should say why
    And every operation listed as recorded only when it stores something should be a documented write on a mount that records changes, and say why

  Scenario: Every MCP tool listed as not recorded is a registered write tool, and says why
    Given the registered MCP tools
    Then every tool listed as not recorded should be a registered write tool
    And every tool listed as not recorded should say why
    And every tool listed as recorded only when it stores something should be a registered write tool, and say why

  Scenario: Every recorded write, through REST or MCP, has one kind of record (Git Issue #171)
    Given the contract document "docs/openapi.yaml" and the mounted routes
    And the registered MCP tools
    Then every documented write that is recorded should have a kind of record
    And every write tool that is recorded should have a kind of record
    And every kind of entry but a change should have a kind of record
    And no mount or tool prefix should belong to two kinds of record
    And no kind of entry should belong to two kinds of record
    And a prefix that starts with another one should be found, whichever is listed first
