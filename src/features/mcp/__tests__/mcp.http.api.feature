Feature: POST /api/mcp speaks stateless MCP over HTTP
  A real token POSTs JSON-RPC and gets plain JSON back; every other method, shape or header is refused with a
  precise status.

  Scenario: initialize answers with the server's capabilities and no session
    Given an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"1"}}} to "/api/mcp"
    Then the response status is 200
    And the response body "jsonrpc" equals "2.0"
    And the response body "result.capabilities" equals {"tools":{"listChanged":false}}
    And the response should have no header "mcp-session-id"

  Scenario: tools/list and tools/call work on separate, independent requests
    Given a probe tool "probe_echo" that requires "read" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":2,"method":"tools/list"} to "/api/mcp"
    Then the response status is 200
    And the listed probe tools are "probe_echo"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"probe_echo","arguments":{"text":"hi"}}} to "/api/mcp"
    Then the response status is 200
    And the response body "result.structuredContent.echoed.text" equals "hi"
    And the response body "result.structuredContent.owner" equals "admin@curiouslearning.org"
    And the response should have no header "mcp-session-id"

  Scenario: A notification is accepted with 202
    Given an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","method":"notifications/initialized"} to "/api/mcp"
    Then the response status is 202

  Scenario Outline: GET and DELETE with a token are 405 with Allow POST
    Given an "edit" token owned by an "admin"
    When I <method> "/api/mcp"
    Then the response status is 405
    And the response header "allow" is "POST"

    Examples:
      | method |
      | GET    |
      | DELETE |

  Scenario Outline: Without a token GET and DELETE are 401 first
    When I <method> "/api/mcp"
    Then the response status is 401
    And the response error code is "UNAUTHENTICATED"

    Examples:
      | method |
      | GET    |
      | DELETE |

  Scenario: A JSON-RPC batch is refused before the transport, and no tool in it runs
    Given a probe tool "probe_write" that requires "edit" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON array [{"jsonrpc":"2.0","id":1,"method":"tools/list"},{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"probe_write","arguments":{}}}] to "/api/mcp"
    Then the response status is 400
    And the response body "error.code" equals -32600
    And the app should have logged 0 "mcp tool write" lines

  Scenario: A compressed body is refused
    Given an "edit" token owned by an "admin"
    When I POST a gzip-encoded JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    Then the response status is 415

  Scenario: An Accept header without both media types is 406
    Given an "edit" token owned by an "admin"
    And the Accept header is "application/json"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    Then the response status is 406

  Scenario: A missing Accept header is 406
    Given an "edit" token owned by an "admin"
    And there is no Accept header
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    Then the response status is 406

  Scenario: A body over 8 MB with a token is 413 in the standard envelope
    Given an "edit" token owned by an "admin"
    When I POST "/api/mcp" a JSON body of 9 MB
    Then the response status is 413
    And the response error code is "PAYLOAD_TOO_LARGE"

  Scenario Outline: With MCP_ENABLED=false every method is 404, token or not
    Given the MCP endpoint is turned off
    And an "edit" token owned by an "admin"
    When I <method> "/api/mcp"
    Then the response status is 404
    And the response error code is "NOT_FOUND"
    And the response error message is "Route <method> /api/mcp not found"

    Examples:
      | method |
      | GET    |
      | POST   |
      | DELETE |

  # The access rules over the real wiring (a probe tool stands in for the feature tools).

  Scenario: An edit token lists and calls a write tool
    Given a probe tool "probe_read" that requires "read" and echoes its input
    And a probe tool "probe_write" that requires "edit" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    Then the listing has 2 probe tools
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"probe_write","arguments":{"text":"x"}}} to "/api/mcp"
    Then the response status is 200
    And the tool call succeeded
    And the response body "result.structuredContent.echoed.text" equals "x"

  Scenario: An upload token lists reads only and is refused a write
    Given a probe tool "probe_read" that requires "read" and echoes its input
    And a probe tool "probe_write" that requires "edit" and echoes its input
    And an "upload" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    Then the listing has 1 probe tool
    And the listed probe tools are "probe_read"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"probe_write","arguments":{}}} to "/api/mcp"
    Then the response body "result.isError" equals true
    And the tool error code is "FORBIDDEN"

  Scenario: A removed owner's token is 401
    Given an "edit" token owned by an "admin"
    And the token's owner is removed
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    Then the response status is 401
    And the response header "www-authenticate" matches "^Bearer realm=.cl-cms-mcp., resource_metadata=.http://127\.0\.0\.1:\d+/\.well-known/oauth-protected-resource/api/mcp.$"

  Scenario: A deactivated admin's edit token is 401 for an admin tool, and the tool does not run (Git Issue #113)
    Given an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"apps_create","arguments":{"name":"Before","url":"https://games.example.org/before"}}} to "/api/mcp"
    Then the tool call succeeded
    And the app should have logged 1 "mcp tool write" line
    Given the token's owner is removed
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"apps_create","arguments":{"name":"After","url":"https://games.example.org/after"}}} to "/api/mcp"
    Then the response status is 401
    And the app should have logged 1 "mcp tool write" line

  Scenario: A demoted owner's edit token loses writes at once
    Given a probe tool "probe_write" that requires "edit" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"probe_write","arguments":{}}} to "/api/mcp"
    Then the tool call succeeded
    Given the token's owner is demoted to "contributor"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"probe_write","arguments":{}}} to "/api/mcp"
    Then the tool error code is "FORBIDDEN"

  Scenario: A session cookie alone is refused on /api/mcp
    Given I hold only a session cookie of an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/list"} to "/api/mcp"
    Then the response status is 401

  Scenario: Write calls are counted per owner and a refused one never runs (FR-033)
    Given the MCP limits are 100 requests and 1 writes per minute
    And a probe tool "probe_write" that requires "edit" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"probe_write","arguments":{}}} to "/api/mcp" 2 times
    Then the statuses of those requests are "200,429"
    And the app should have logged 1 "mcp tool write" line

  Scenario: Result URLs are absolute, from PUBLIC_API_BASE
    Given PUBLIC_API_BASE is "https://api.example.org"
    And a probe tool "probe_read" that requires "read" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"probe_read","arguments":{}}} to "/api/mcp"
    Then the response body "result.structuredContent.base" equals "https://api.example.org"

  Scenario: Without PUBLIC_API_BASE result URLs use the request origin
    Given a probe tool "probe_read" that requires "read" and echoes its input
    And an "edit" token owned by an "admin"
    When I POST the JSON-RPC {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"probe_read","arguments":{}}} to "/api/mcp"
    Then the response body "result.structuredContent.base" matches "^http://127\.0\.0\.1:[0-9]+$"
