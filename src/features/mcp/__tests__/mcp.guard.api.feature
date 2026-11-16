Feature: The token guard admits only MCP tokens
  A mount with access "token" answers 401 in the standard envelope to everything but a valid token of an allowlisted
  owner, before any body is read.

  Background:
    Given a probe router mounted at "/api/probe" with access "token" and a body limit of "8mb"

  Scenario: No Authorization header is 401 with a Bearer challenge
    When I POST "/api/probe"
    Then the response status is 401
    And the response error code is "UNAUTHENTICATED"
    And the response header "www-authenticate" matches "^Bearer realm=.cl-cms-mcp., resource_metadata=.http://127\.0\.0\.1:\d+/\.well-known/oauth-protected-resource/api/mcp.$"

  Scenario Outline: A header that names no usable token is 401 with the same challenge
    Given the Authorization header is "<header>"
    When I POST "/api/probe"
    Then the response status is 401
    And the response error code is "UNAUTHENTICATED"
    And the response header "www-authenticate" matches "^Bearer realm=.cl-cms-mcp., resource_metadata=.http://127\.0\.0\.1:\d+/\.well-known/oauth-protected-resource/api/mcp.$"

    Examples:
      | header                                     |
      | Bearer                                     |
      | Basic dXNlcjpwYXNz                         |
      | Bearer not-a-crmcp-token                   |
      | Bearer crmcp_0000000000000000000000000000000000000000000000ab |

  Scenario: A token whose owner was removed is 401
    Given an "edit" token owned by an "admin"
    And the token's owner is removed
    When I POST "/api/probe"
    Then the response status is 401
    And the response header "www-authenticate" matches "^Bearer realm=.cl-cms-mcp., resource_metadata=.http://127\.0\.0\.1:\d+/\.well-known/oauth-protected-resource/api/mcp.$"

  Scenario: A session cookie alone is not a token
    Given I hold only a session cookie of an "admin"
    When I POST "/api/probe"
    Then the response status is 401
    And the response error code is "UNAUTHENTICATED"

  Scenario: A valid token reaches the router with its context in res.locals
    Given an "edit" token owned by an "admin"
    When I POST "/api/probe"
    Then the response status is 200
    And the response body "owner" equals "admin@curiouslearning.org"
    And the response body "permission" equals "edit"

  Scenario: The guard runs before the body parser: a 9 MB body without a token is 401, not 413
    When I POST "/api/probe" a JSON body of 9 MB
    Then the response status is 401

  Scenario: With a token the same body is 413 in the standard envelope
    Given an "edit" token owned by an "admin"
    When I POST "/api/probe" a JSON body of 9 MB
    Then the response status is 413
    And the response error code is "PAYLOAD_TOO_LARGE"
