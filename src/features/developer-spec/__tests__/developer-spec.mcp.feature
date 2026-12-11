Feature: An AI client reads the game developer spec through MCP (CLT-131, FR-009, FR-010)
  One read tool, open to every token, returns a spec document (the main spec when no id is given) with its version, its
  absolute public URL and its whole Markdown text, plus the list of the other documents. The text is the same as the
  public REST read's. The test MCP context's public base is https://api.example.org.

  @tool:developer_spec_get
  Scenario: Every token sees the tool, read-only
    Given an "upload" token owned by a "contributor"
    When I list the tools
    Then the listed tools should include "developer_spec_get"
    And the listed tool "developer_spec_get" should be annotated read-only
    And the listed tool "developer_spec_get" should be annotated idempotent
    And the listed tool "developer_spec_get" should not be annotated destructive

  @tool:developer_spec_get
  Scenario: Without an id, the main spec, whole, with its version and public URL
    Given an "upload" token owned by a "contributor"
    When I call the tool "developer_spec_get" with {}
    Then the result is not an error
    And the result "id" equals "game-developer-spec"
    And the result "title" equals "Curious Learning game developer specification"
    And the result "version" equals "2.0"
    And the result "updated" is a string
    And the result "url" equals "https://api.example.org/api/public/developer-spec/game-developer-spec"
    And the result "markdown" is the text of GET "/api/public/developer-spec/game-developer-spec"
    And the result "documents" has 3 items
    And the result "documents.1.url" equals "https://api.example.org/api/public/developer-spec/asset-requirements"

  @tool:developer_spec_get
  Scenario: The asset requirements reference by its id, with an edit token too
    Given an "edit" token owned by an "admin"
    When I call the tool "developer_spec_get" with {"id":"asset-requirements"}
    Then the result "id" equals "asset-requirements"
    And the result "version" equals "1.0"
    And the result "markdown" is the text of GET "/api/public/developer-spec/asset-requirements"
    And the result "markdown" contains "asset-requirements.json"

  @tool:developer_spec_get
  Scenario: The parent app reading contract by its id (issue #87)
    Given an "upload" token owned by a "contributor"
    When I call the tool "developer_spec_get" with {"id":"parent-app-contract"}
    Then the result "id" equals "parent-app-contract"
    And the result "version" equals "1.0"
    And the result "url" equals "https://api.example.org/api/public/developer-spec/parent-app-contract"
    And the result "markdown" is the text of GET "/api/public/developer-spec/parent-app-contract"
    And the result "markdown" contains "static/v2/index.json"

  @tool:developer_spec_get
  Scenario: An unknown id is NOT_FOUND and names the documents that exist
    Given an "upload" token owned by a "contributor"
    When I call the tool "developer_spec_get" with {"id":"game-spec"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "game-developer-spec, asset-requirements, parent-app-contract"
    And the error message should not include "list the assets"

  @tool:developer_spec_get
  Scenario Outline: A malformed id, or anything else, is a VALIDATION error
    Given an "upload" token owned by a "contributor"
    When I call the tool "developer_spec_get" with <input>
    Then the result is an error "VALIDATION"

    Examples:
      | input                                    |
      | {"id":"../package.json"}                 |
      | {"id":"Game-Developer-Spec"}             |
      | {"id":7}                                 |
      | {"id":"game-developer-spec","raw":true}  |
