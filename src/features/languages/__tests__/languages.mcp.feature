Feature: languages_list tool (spec 021, T017)

  @tool:languages_list
  Scenario: The tool returns what GET /api/languages returns
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_list" with {}
    Then the result "languages" matches the REST response of GET "/api/languages"
    And the result "languages.0.code" is a string

  @tool:languages_list
  Scenario: An upload token can call it, and it is read-only
    Given an "upload" token owned by a "contributor"
    When I list the tools
    Then the listed tools should include "languages_list"
    And the listed tool "languages_list" should be annotated read-only
    When I call the tool "languages_list" with {}
    Then the result is not an error
