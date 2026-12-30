Feature: The recording worklist read tool (Git Issue #41)
  The tool calls the service the REST route calls; the rules are in `recording-worklist.service.feature`.

  @tool:recording_worklist_get
  Scenario: The tool answers what GET /api/languages/{code}/worklist answers, and is read-only
    Given an "upload" token owned by a "contributor"
    When I call the tool "recording_worklist_get" with {"language":"en","type":"grapheme","limit":3,"offset":1}
    Then the result equals the REST response of GET "/api/languages/en/worklist?type=grapheme&limit=3&offset=1"
    And the result "total" equals 26
    When I list the tools
    Then the listed tool "recording_worklist_get" should be annotated read-only

  @tool:recording_worklist_get
  Scenario: The tool says what a game switched on asks for beyond the library, as REST does
    Given an "upload" token owned by a "contributor"
    And an admin publishes the language "en" with the app "ftm"
    When I call the tool "recording_worklist_get" with {"language":"en","type":"word","limit":1}
    Then the result equals the REST response of GET "/api/languages/en/worklist?type=word&limit=1"
    And the result "toCreate.0.upTo" equals 180
    And the result "toCreate.0.tag" equals "ftm"

  @tool:recording_worklist_get
  Scenario: An unknown language is NOT_FOUND with a next step
    Given an "upload" token owned by a "contributor"
    When I call the tool "recording_worklist_get" with {"language":"xx"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "languages_list"

  @tool:recording_worklist_get
  Scenario: The language code is taken in any case, as REST takes it
    Given an "upload" token owned by a "contributor"
    When I call the tool "recording_worklist_get" with {"language":"EN","limit":1}
    Then the result equals the REST response of GET "/api/languages/EN/worklist?limit=1"

  @tool:recording_worklist_get
  Scenario: A page is at most 100 items, half of REST's, so an answer stays readable for an AI client
    Given an "upload" token owned by a "contributor"
    When I call the tool "recording_worklist_get" with {"language":"en","limit":100}
    Then the result "limit" equals 100
    When I call the tool "recording_worklist_get" with {"language":"en","limit":101}
    Then the result is an error "VALIDATION"
