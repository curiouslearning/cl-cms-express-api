Feature: The MCP SDK is pinned and only its transport and server parts are used

  Scenario: The SDK is pinned to the exact version the lockfile resolves
    Then package.json should pin "@modelcontextprotocol/sdk" to the version the lockfile resolves, without a range

  Scenario: No source file imports the SDK's auth, sse or middleware modules
    Then no file under "src" should import a forbidden SDK module

  Scenario Outline: The check recognises each forbidden module and lets the used ones through
    Then the source "<source>" should be reported as <verdict>

    Examples:
      | source                                                                             | verdict       |
      | import { x } from '@modelcontextprotocol/sdk/server/auth/router.js';                | a violation   |
      | import { x } from '@modelcontextprotocol/sdk/server/sse.js';                        | a violation   |
      | import { x } from '@modelcontextprotocol/sdk/server/middleware/hostHeaderValidation.js'; | a violation |
      | const m = await import('@modelcontextprotocol/sdk/server/auth/types.js');           | a violation   |
      | import { x } from '@modelcontextprotocol/sdk/server/streamableHttp.js';             | fine          |
      | import { x } from '@modelcontextprotocol/sdk/server/index.js';                      | fine          |
