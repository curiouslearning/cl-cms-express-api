Feature: The Claude connector's OAuth endpoints
  Discovery, Dynamic Client Registration, the authorize page where a member pastes an MCP token, the token endpoint and
  revocation, through HTTP (spec 025). The code verifier is "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", whose S256
  challenge is "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM".

  Scenario: Both discovery documents describe the MCP endpoint and this authorization server
    Given the server's public base is "https://cms.example.org"
    When I GET "/.well-known/oauth-protected-resource/api/mcp"
    Then the response status should be 200
    And the response header "Cache-Control" should be "no-store"
    And the response should be exactly:
      """
      {
        "resource": "https://cms.example.org/api/mcp",
        "authorization_servers": ["https://cms.example.org"],
        "scopes_supported": ["mcp"],
        "bearer_methods_supported": ["header"],
        "resource_name": "Curious Learning CMS"
      }
      """
    When I GET "/.well-known/oauth-protected-resource"
    Then the response field "resource" should be "https://cms.example.org/api/mcp"
    When I GET "/.well-known/oauth-authorization-server"
    Then the response status should be 200
    And the response should be exactly:
      """
      {
        "issuer": "https://cms.example.org",
        "authorization_endpoint": "https://cms.example.org/api/oauth/authorize",
        "token_endpoint": "https://cms.example.org/api/oauth/token",
        "registration_endpoint": "https://cms.example.org/api/oauth/register",
        "revocation_endpoint": "https://cms.example.org/api/oauth/revoke",
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": ["mcp"],
        "authorization_response_iss_parameter_supported": true
      }
      """

  Scenario: Without PUBLIC_API_BASE the documents use the request's origin
    When I GET "/.well-known/oauth-authorization-server"
    Then the response field "issuer" should be the request origin
    And the response field "token_endpoint" should be the request origin followed by "/api/oauth/token"

  Scenario: Claude registers itself as a public client
    When a client registers with:
      """
      { "client_name": "Claude", "redirect_uris": ["https://claude.ai/api/mcp/auth_callback"], "token_endpoint_auth_method": "client_secret_post", "logo_uri": "https://claude.ai/logo.png" }
      """
    Then the response status should be 201
    And the response header "Cache-Control" should be "no-store"
    And the response should match:
      """
      {
        "client_name": "Claude",
        "redirect_uris": ["https://claude.ai/api/mcp/auth_callback"],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none"
      }
      """
    And the response should have no "client_secret"

  Scenario Outline: Bad registrations get OAuth errors
    When a client registers with:
      """
      <body>
      """
    Then the response status should be 400
    And the OAuth error should be "<error>"

    Examples:
      | body                                                                                         | error                   |
      | { "redirect_uris": ["https://evil.example/cb"] }                                             | invalid_redirect_uri    |
      | { "redirect_uris": [] }                                                                      | invalid_redirect_uri    |
      | { "client_name": "x" }                                                                       | invalid_redirect_uri    |
      | { "redirect_uris": ["http://localhost/cb"], "grant_types": ["client_credentials"] }          | invalid_client_metadata |
      | { "redirect_uris": ["http://localhost/cb"], "response_types": ["token"] }                    | invalid_client_metadata |
      | { "redirect_uris": ["http://localhost/cb"], "client_name": "a\u0000b" }                     | invalid_client_metadata |

  Scenario: The authorize page names the client, the return host and the Tokens page
    Given Claude is registered as "Claude <b>bot</b>"
    When the browser opens the authorize page
    Then the response status should be 200
    And the response should be an HTML page containing "Claude &lt;b&gt;bot&lt;/b&gt;"
    And the page should contain "claude.ai"
    And the page should contain "href=\"/tokens\""
    And the page should contain "name=\"mcp_token\""
    And the response header "Content-Security-Policy" should be "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai; frame-ancestors 'none'; base-uri 'none'"

  Scenario: An unknown client gets an error page, not a redirect
    When the browser opens the authorize page for the client "nobody"
    Then the response status should be 400
    And the response should be an HTML page containing "cannot be completed"
    And the response header "Location" should be absent

  Scenario: A NUL in the authorize request is the malformed-request page, not a 500 (Git Issue #149)
    When I GET "/api/oauth/authorize?client_id=%00"
    Then the response status should be 400
    And the response should be an HTML page containing "malformed"
    And the response header "Location" should be absent

  Scenario: A request without PKCE goes back to Claude with an error
    Given Claude is registered as "Claude"
    When the browser opens the authorize page without a code challenge
    Then the response status should be 302
    And the redirect should go to "https://claude.ai/api/mcp/auth_callback" with "error" "invalid_request" and "state" "st-1"

  Scenario: Pasting a valid MCP token sends a code back, and the code becomes tokens
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    When the member pastes the MCP token and clicks Connect
    Then the response status should be 303
    And the redirect should go to "https://claude.ai/api/mcp/auth_callback" with a code, "state" "st-1" and the issuer
    When Claude exchanges the code
    Then the response status should be 200
    And the response header "Cache-Control" should contain "no-store"
    And the response header "Pragma" should be "no-cache"
    And the response should match:
      """
      { "token_type": "Bearer", "expires_in": 3600, "scope": "mcp" }
      """
    When Claude exchanges the code
    Then the response status should be 400
    And the OAuth error should be "invalid_grant"

  Scenario: An invalid token shows the form again with an error and issues no code
    Given Claude is registered as "Claude"
    When the member pastes "crmcp_not-a-real-token-value" and clicks Connect
    Then the response status should be 400
    And the response should be an HTML page containing "isn&#39;t valid"
    And the page should not contain "crmcp_not-a-real-token-value"
    And the response header "Location" should be absent

  Scenario: Cancel sends access_denied back
    Given Claude is registered as "Claude"
    When the member clicks Cancel
    Then the response status should be 303
    And the redirect should go to "https://claude.ai/api/mcp/auth_callback" with "error" "access_denied" and "state" "st-1"

  Scenario: Refreshing rotates the tokens, and revoking ends the grant
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    And Claude has connected with the MCP token
    When Claude refreshes
    Then the response status should be 200
    When Claude refreshes with the previous refresh token
    Then the response status should be 400
    And the OAuth error should be "invalid_grant"
    When Claude revokes its refresh token
    Then the response status should be 200
    And the response should be exactly:
      """
      {}
      """
    When Claude refreshes
    Then the response status should be 400
    And the OAuth error should be "invalid_grant"

  Scenario Outline: Token endpoint errors
    Given Claude is registered as "Claude"
    When Claude posts to the token endpoint "<form>"
    Then the response status should be <status>
    And the OAuth error should be "<error>"

    Examples:
      | form                                                         | status | error                  |
      | grant_type=client_credentials                                | 400    | unsupported_grant_type |
      | client_id={{client}}                                         | 400    | invalid_request        |
      | grant_type=authorization_code&client_id={{client}}           | 400    | invalid_request        |
      | grant_type=refresh_token&refresh_token=x&client_id=nobody    | 401    | invalid_client         |
      | grant_type=refresh_token&refresh_token=crmcprt_x&client_id={{client}} | 400 | invalid_grant   |
      | grant_type=refresh_token&refresh_token=x&client_id=%00       | 400    | invalid_request        |

  Scenario: Revoking without a token is an OAuth error
    When Claude posts to the revocation endpoint "client_id=x"
    Then the response status should be 400
    And the OAuth error should be "invalid_request"

  Scenario: Pasting tokens is limited like signing in; Claude's calls have their own bucket
    Given the rate limits are 100 requests, 2 sign-ins and 3 OAuth calls per minute
    And Claude is registered as "Claude"
    When the member pastes "crmcp_x" and clicks Connect 3 times
    Then the last response status should be 429
    When Claude posts to the token endpoint "grant_type=client_credentials" 3 times
    Then the last response status should be 429
    And the OAuth error should be "temporarily_unavailable"
    And the response header "Retry-After" should match "^[0-9]+$"
    And the response header "RateLimit-Limit" should be "3"

  Scenario: Claude's OAuth calls are not counted by the general per-IP /api limit (spec 025)
    Given the rate limits are 2 requests, 2 sign-ins and 4 OAuth calls per minute
    When Claude posts to the token endpoint "grant_type=client_credentials" 4 times
    Then the last response status should be 400
    When Claude posts to the token endpoint "grant_type=client_credentials"
    Then the response status should be 429

  Scenario: With MCP turned off every endpoint is 404
    Given MCP is turned off
    When I GET "/.well-known/oauth-protected-resource/api/mcp"
    Then the response status should be 404
    When I GET "/.well-known/oauth-authorization-server"
    Then the response status should be 404
    When a client registers with:
      """
      { "redirect_uris": ["https://claude.ai/api/mcp/auth_callback"] }
      """
    Then the response status should be 404

  Scenario: No raw secret reaches the logs
    Given Claude is registered as "Claude"
    And "editor" holds an "edit" MCP token
    And Claude has connected with the MCP token
    When Claude refreshes
    Then no log line should contain the MCP token, the code or any issued token
