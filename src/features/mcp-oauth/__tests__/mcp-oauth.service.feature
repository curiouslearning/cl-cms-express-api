Feature: MCP OAuth rules
  The authorization server in front of the MCP endpoint (spec 025): clients register themselves, a member approves by
  pasting an MCP token, codes become access and refresh tokens bound to that MCP token. Fakes stand in for the MCP
  tokens feature and the clock. The server is "https://cms.example.org", its resource "https://cms.example.org/api/mcp".

  Background:
    Given the time is "2026-11-13T10:00:00.000Z"
    And the MCP token "t-edit" is valid as "crmcp_good"

  Scenario: Registration accepts Claude's callbacks and loopback URIs, and issues public clients
    When a client registers the redirect URIs "https://claude.ai/api/mcp/auth_callback, https://claude.com/api/mcp/auth_callback, http://localhost:3118/callback, http://127.0.0.1/cb, http://[::1]:9000/cb"
    Then the registration should succeed with token_endpoint_auth_method "none" and no secret

  Scenario Outline: Registration refuses other redirect URIs
    When a client registers the redirect URIs "<uris>"
    Then the registration should fail with "invalid_redirect_uri"

    Examples:
      | uris                                               |
      | https://evil.example/cb                            |
      | http://example.org/cb                              |
      | https://claude.ai/api/mcp/auth_callback#frag       |
      | https://claude.ai/api/mcp/auth_callback/extra      |
      | https://localhost/cb                               |
      | http://user:pw@localhost/cb                        |
      | not a url                                          |
      | https://claude.ai.evil.com/api/mcp/auth_callback   |
      | https://claude.ai/api/mcp/auth_callback/../x       |
      | https://CLAUDE.AI/api/mcp/auth_callback            |
      | http://localhost.evil.com/cb                       |
      | http://localhost:80@evil.com/cb                    |
      | http://127.0.0.1.evil.com/cb                       |

  Scenario: An unknown client or an unregistered redirect URI is an error page, never a redirect
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback, http://localhost:3118/callback"
    When the authorization request uses an unknown client
    Then the check should be an error page
    When the authorization request uses the redirect URI "https://claude.com/api/mcp/auth_callback"
    Then the check should be an error page
    When the authorization request uses the redirect URI "http://localhost:3118/other"
    Then the check should be an error page
    When the authorization request uses the redirect URI "http://localhost:3118/callback/../x"
    Then the check should be an error page
    When the authorization request uses the redirect URI "http://localhost.evil.com:3118/callback"
    Then the check should be an error page
    When the authorization request uses the redirect URI "http://localhost:3118@evil.com/callback"
    Then the check should be an error page
    When the authorization request uses the redirect URI "https://claude.ai.evil.com/api/mcp/auth_callback"
    Then the check should be an error page
    When the authorization request uses the redirect URI "http://localhost:50123/callback"
    Then the check should show the page for "Claude"

  Scenario Outline: Bad request parameters go back to the client with an error and the state
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    When the authorization request has <change>
    Then the check should redirect to "https://claude.ai/api/mcp/auth_callback" with the error "<error>" and the state "s-1"

    Examples:
      | change                                   | error                     |
      | the response type "token"                | unsupported_response_type |
      | no code challenge                        | invalid_request           |
      | the code challenge method "plain"        | invalid_request           |
      | the code challenge "short"               | invalid_request           |
      | the resource "https://other.example/mcp" | invalid_target            |

  Scenario: The resource may be omitted or written with a trailing slash and upper-case host
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    When the authorization request has the resource "https://CMS.example.org/api/mcp/"
    Then the check should show the page for "Claude"
    When the authorization request has no resource
    Then the check should show the page for "Claude"

  Scenario: A valid MCP token approves: the code goes back with the state and the issuer
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    When the member approves with " crmcp_good "
    Then the browser should go to "https://claude.ai/api/mcp/auth_callback" with a code, the state "s-1" and the issuer "https://cms.example.org"

  Scenario: Issuing a code purges the codes that expired
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the member approved with "crmcp_good"
    When 5 minutes pass
    And the member approves with "crmcp_good"
    Then the first code should no longer be stored

  Scenario: An invalid MCP token issues no code
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    When the member approves with "crmcp_bad"
    Then the approval should be refused for the token

  Scenario: Cancelling sends access_denied
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    When the member cancels
    Then the cancel should go to "https://claude.ai/api/mcp/auth_callback" with the error "access_denied" and the state "s-1"

  Scenario: A code becomes tokens bound to the MCP token, once
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the member approved with "crmcp_good"
    When the client exchanges the code
    Then it should get an access token for 3600 seconds, a refresh token and the scope "mcp"
    And the access token should stand for the MCP token "t-edit"
    When the client exchanges the code
    Then the token request should fail with "invalid_grant"

  Scenario Outline: A code exchange with a wrong detail fails and still burns the code
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And another client "Other" registered with "https://claude.ai/api/mcp/auth_callback"
    And the member approved with "crmcp_good"
    When the client exchanges the code with <change>
    Then the token request should fail with "<error>"
    When the client exchanges the code
    Then the token request should fail with "invalid_grant"

    Examples:
      | change                                                 | error          |
      | the verifier of another challenge                      | invalid_grant  |
      | the other client's id                                  | invalid_grant  |
      | the redirect URI "https://claude.com/api/mcp/auth_callback" | invalid_grant |

  Scenario: Other code exchange failures
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the member approved with "crmcp_good"
    When the client exchanges the code with an unknown client id
    Then the token request should fail with "invalid_client" and status 401
    When the client exchanges the code with the resource "https://other.example/mcp"
    Then the token request should fail with "invalid_target"
    When the client exchanges the code "not-a-code"
    Then the token request should fail with "invalid_grant"

  Scenario: An expired code fails
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the member approved with "crmcp_good"
    When 5 minutes pass
    And the client exchanges the code
    Then the token request should fail with "invalid_grant"

  Scenario: A code whose MCP token was revoked meanwhile fails
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the member approved with "crmcp_good"
    When the MCP token "t-edit" is revoked
    And the client exchanges the code
    Then the token request should fail with "invalid_grant"

  Scenario: Refreshing rotates both tokens
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When the client refreshes
    Then it should get an access token for 3600 seconds, a refresh token and the scope "mcp"
    And the new access token should stand for the MCP token "t-edit"
    And the old access token should stand for nothing
    When the client refreshes with the old refresh token
    Then the token request should fail with "invalid_grant"

  Scenario: Access tokens expire after an hour
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When 60 minutes pass
    Then the access token should stand for nothing

  Scenario: A refresh token older than 30 days fails
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When 30 days pass
    And the client refreshes
    Then the token request should fail with "invalid_grant"

  Scenario: A refresh after the MCP token was revoked fails
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When the MCP token "t-edit" is revoked
    And the client refreshes
    Then the token request should fail with "invalid_grant"

  Scenario Outline: A refresh by the wrong client or with a made-up token fails
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And another client "Other" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When the client refreshes <as>
    Then the token request should fail with "<error>" and status <status>

    Examples:
      | as                        | error          | status |
      | as the other client       | invalid_grant  | 400    |
      | with an unknown client id | invalid_client | 401    |
      | with a made-up token      | invalid_grant  | 400    |

  Scenario: A refused refresh of a revoked MCP token removes the grant
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When the MCP token "t-edit" is revoked
    And the client refreshes
    And the MCP token "t-edit" is valid again
    And the client refreshes
    Then the token request should fail with "invalid_grant"

  Scenario Outline: Revoking either token ends the grant
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And another client "Other" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When <who> revokes its <which> token
    Then the access token should stand for <result>

    Examples:
      | who              | which   | result                  |
      | the client       | access  | nothing                 |
      | the client       | refresh | nothing                 |
      | the other client | access  | the MCP token "t-edit"  |
      | anyone           | access  | nothing                 |

  Scenario: Registering prunes abandoned registrations older than 7 days
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    When 8 days pass
    And another client "Other" registered with "https://claude.ai/api/mcp/auth_callback"
    Then the first client should be gone

  Scenario: A recent abandoned registration is kept
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    When 6 days pass
    And another client "Other" registered with "https://claude.ai/api/mcp/auth_callback"
    Then the first client should still be known

  Scenario: A client that once got a grant is never pruned, even idle for more than 30 days
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When the client revokes its refresh token
    And 40 days pass
    And another client "Other" registered with "https://claude.ai/api/mcp/auth_callback"
    Then the first client should still be known

  Scenario: A client with a live grant is kept
    Given a client "Claude" registered with "https://claude.ai/api/mcp/auth_callback"
    And the client holds tokens for "crmcp_good"
    When 29 days pass
    And the client refreshes
    And 2 days pass
    And another client "Other" registered with "https://claude.ai/api/mcp/auth_callback"
    Then the first client should still be known

  Scenario: Revoking an unknown token changes nothing
    When anyone revokes the token "crmcpat_unknown"
    And anyone revokes the token "something-else"
    Then nothing should have failed

  Scenario: Strings that are not access tokens stand for nothing
    Then the access token "crmcp_good" should stand for nothing
