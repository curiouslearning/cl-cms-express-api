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
    And the response body "result.tools.0.name" equals "probe_echo"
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

  Scenario: A JSON-RPC batch is refused before the transport
    Given an "edit" token owned by an "admin"
    When I POST the JSON array [{"jsonrpc":"2.0","id":1,"method":"tools/list"}] to "/api/mcp"
    Then the response status is 400
    And the response body "error.code" equals -32600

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

    Examples:
      | method |
      | GET    |
      | POST   |
      | DELETE |
