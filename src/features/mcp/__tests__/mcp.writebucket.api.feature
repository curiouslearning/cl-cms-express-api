Feature: The write bucket charges every non-read tool (spec 021, T027)
  The rate limiter classifies a call by the tool's `requires`, read from `registry.tools()`: a read tool is never
  charged to the write bucket, every other registered tool is.

  Scenario: Every registered tool is charged exactly when it is not a read tool
    Given the MCP limits are 1000 requests and 1 writes per minute
    And an "edit" token owned by an "admin"
    Then every registered tool is charged to the write bucket exactly when it is not a read tool
