Feature: One MCP server per request answers for the caller's token
  Driven by a real SDK client over an in-memory transport, so the SDK, Express-free wiring and Zod 4 schemas are
  proven together.

  Background:
    Given a registry with a read tool "probe_read" and an edit tool "probe_write"

  Scenario: Initialize advertises tools only, without list changes
    Given an "upload" token context of a "contributor"
    When a client connects
    Then the server capabilities should be exactly {"tools":{"listChanged":false}}

  Scenario: tools/list is exactly what the registry lists for the context
    Given an "edit" token context of a "user"
    When a client connects
    And the client lists the tools
    Then the listed tools should equal the registry's list for the context
    And the listed tool names should be "probe_read,probe_write"

  Scenario: An upload token lists only the read tool
    Given an "upload" token context of a "contributor"
    When a client connects
    And the client lists the tools
    Then the listed tool names should be "probe_read"

  Scenario: A permitted call returns structuredContent and the same JSON as one text part
    Given an "edit" token context of a "user"
    When a client connects
    And the client calls "probe_write" with {"text":"hello"}
    Then the call should succeed with structuredContent {"echoed":{"text":"hello"}}
    And the call should have one text part equal to that JSON

  Scenario: A tool error keeps its code, message and details
    Given an "edit" token context of a "user"
    When a client connects
    And the client calls "probe_write" with {"text":5}
    Then the call should be an error "VALIDATION" with a message
    And its details should list at least one issue

  Scenario: A hidden tool is FORBIDDEN, as in the registry
    Given an "upload" token context of a "contributor"
    When a client connects
    And the client calls "probe_write" with {}
    Then the call should be an error "FORBIDDEN" with a message

  Scenario: Closing the response closes the server and the transport
    Given an "edit" token context of a "user"
    When a client connects
    And the response is closed
    Then the server and the transport should be closed
