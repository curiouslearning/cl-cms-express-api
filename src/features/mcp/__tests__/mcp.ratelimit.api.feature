Feature: MCP rate limits per token owner
  Two fixed one-minute buckets per owner, counted in memory with an injected clock: every POST, and the write tool
  calls among them. The limits here are 3 requests and 2 writes.

  Scenario: The request after the limit is 429 with Retry-After and RateLimit headers
    Given the MCP limits are 3 requests and 2 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 4 times
    Then the statuses of those requests are "200,200,200,429"
    And the response error code is "TOO_MANY_REQUESTS"
    And the response header "retry-after" matches "^[0-9]+$"
    And the response header "ratelimit-limit" is "3"
    And the response header "ratelimit-remaining" is "0"

  Scenario: The general per-IP /api limit does not apply to /api/mcp; the per-owner limit still does (spec 025)
    Given the general /api limit is 3 requests per minute
    And the MCP limits are 5 requests and 2 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 6 times
    Then the statuses of those requests are "200,200,200,200,200,429"
    And the response header "ratelimit-limit" is "5"

  Scenario Outline: Refused MCP requests from one IP are limited per IP (spec 025)
    Given the general /api limit is 3 requests per minute
    And the Authorization header is "<header>"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 5 times
    Then the statuses of those requests are "401,401,401,429,429"
    And the response error code is "TOO_MANY_REQUESTS"
    And the response header "retry-after" matches "^[0-9]+$"

    Examples:
      | header                                     |
      | Bearer crmcp_bogus                         |
      | Bearer crmcpat_bogus                       |
      | Basic dXNlcjpwYXNz                         |

  Scenario: Valid tokens from an address whose refusals are used up still pass (spec 025)
    Given the general /api limit is 3 requests per minute
    And the MCP limits are 10 requests and 2 writes per minute
    And the Authorization header is "Bearer crmcp_bogus"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 4 times
    And an "edit" token owned by an "admin"
    And I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 4 times
    Then the statuses of those requests are "200,200,200,200"

  Scenario: After a minute the refused-request bucket is open again
    Given the general /api limit is 3 requests per minute
    And the Authorization header is "Bearer crmcp_bogus"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 4 times
    And the clock advances 61 seconds
    And I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    Then the statuses of those requests are "401"

  Scenario: Two tokens of one owner share the bucket, even with the email in another case
    Given the MCP limits are 3 requests and 2 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 2 times
    And an "edit" token owned by an "admin" with the email in upper case
    And I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 2 times
    Then the statuses of those requests are "200,429"

  Scenario: Two owners do not share a bucket
    Given the MCP limits are 3 requests and 2 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 3 times
    And an "edit" token owned by a "user"
    And I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 3 times
    Then the statuses of those requests are "200,200,200"

  Scenario: Write tool calls count against the write bucket, and a refused one never runs
    Given the MCP limits are 100 requests and 2 writes per minute
    And a probe tool "probe_write" that requires "edit" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"probe_write","arguments":{}}} to "/api/mcp" 3 times
    Then the statuses of those requests are "200,200,429"
    And the response error code is "TOO_MANY_REQUESTS"
    And the app should have logged 2 "mcp tool write" lines

  Scenario: Reads, tools/list and initialize are not charged to the write bucket
    Given the MCP limits are 100 requests and 1 writes per minute
    And a probe tool "probe_read" that requires "read" and echoes its input
    And a probe tool "probe_write" that requires "edit" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"probe_read","arguments":{}}} to "/api/mcp" 3 times
    And I POST the JSON-RPC {"jsonrpc":"2.0","id":2,"method":"tools/list"} to "/api/mcp" 3 times
    And I POST the JSON-RPC {"jsonrpc":"2.0","id":3,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}} to "/api/mcp" 3 times
    And I POST the JSON-RPC {"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"probe_write","arguments":{}}} to "/api/mcp" 2 times
    Then the statuses of those requests are "200,429"

  Scenario: An unknown tool name is charged as a write
    Given the MCP limits are 100 requests and 1 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"no_such_tool","arguments":{}}} to "/api/mcp" 2 times
    Then the statuses of those requests are "200,429"

  Scenario: The window resets
    Given the MCP limits are 2 requests and 2 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 3 times
    Then the statuses of those requests are "200,200,429"
    When the clock advances 61 seconds
    And I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 1 times
    Then the statuses of those requests are "200"

  Scenario: The 429 log line names the token
    Given the MCP limits are 1 requests and 1 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 2 times
    Then the app should have logged 1 "mcp rate limited" line
    And the app should have logged a "mcp rate limited" line naming the token's id

  Scenario: The guard runs before the limiters, so an anonymous caller is 401, never counted
    Given the MCP limits are 1 requests and 1 writes per minute
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 3 times
    Then the statuses of those requests are "401,401,401"

  Scenario: A rate-limited owner is refused before the body is read
    Given the MCP limits are 1 requests and 1 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    And I POST the raw body "{this is not json" to "/api/mcp"
    Then the statuses of those requests are "200,429"
    And the response error code is "TOO_MANY_REQUESTS"

  Scenario: Without the limit the same raw body is a 400
    Given the MCP limits are 5 requests and 5 writes per minute
    And an "edit" token owned by an "admin"
    When I POST the raw body "{this is not json" to "/api/mcp"
    Then the response status is 400

  Scenario: Requests that are not POST (answered 405) do not use up the request allowance
    Given the MCP limits are 3 requests and 2 writes per minute
    And an "edit" token owned by an "admin"
    When I GET "/api/mcp"
    And I GET "/api/mcp"
    And I DELETE "/api/mcp"
    And I GET "/api/mcp"
    Then the statuses of those requests are "405,405,405,405"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp" 3 times
    Then the statuses of those requests are "200,200,200"
