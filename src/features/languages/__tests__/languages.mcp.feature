Feature: Languages read tools: languages_list and languages_get (spec 021 T017, spec 022 T003)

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

  @tool:languages_list
  Scenario: The list can be limited to some statuses, as the REST filter does
    Given an "edit" token owned by an "admin"
    And an admin sends POST "/api/languages" with {"code":"de","displayName":"German"}
    And an admin sends POST "/api/languages/fr/status" with {"status":"retired"}
    When I call the tool "languages_list" with {"status":["draft","active"]}
    Then the result "languages" matches the REST response of GET "/api/languages?status=draft,active"
    And the result "languages" has 5 items
    When I call the tool "languages_list" with {"status":["retired"]}
    Then the result "languages" matches the REST response of GET "/api/languages?status=retired"
    And the result "languages.0.code" equals "fr"

  @tool:languages_list
  Scenario Outline: An empty or unknown status filter is a VALIDATION error
    Given an "upload" token owned by an "admin"
    When I call the tool "languages_list" with <input>
    Then the result is an error "VALIDATION"

    Examples:
      | input                       |
      | {"status":[]}               |
      | {"status":["gone"]}         |
      | {"status":"active"}         |
      | {"code":"en"}               |

  @tool:languages_list
  Scenario: The listing tells the model how to pick a language to write into and what the statuses are
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tool "languages_list" description should include "status: ["draft", "active"]"
    And the listed tool "languages_list" output field "languages.status" should be described with "draft (In setup), active (Active), retired (Retired)"
    And the listed tool "languages_list" output schema should not mention "in production"

  @tool:languages_get
  Scenario: One language by code, as GET /api/languages/:code answers it
    Given an "upload" token owned by a "contributor"
    When I list the tools
    Then the listed tools should include "languages_get"
    And the listed tool "languages_get" should be annotated read-only
    When I call the tool "languages_get" with {"code":"es"}
    Then the result equals the REST response of GET "/api/languages/es"
    And the result "status" equals "active"
    And the result "allowedTransitions" equals ["draft","retired"]

  @tool:languages_get
  Scenario: A code is normalised as on REST; an unknown code is NOT_FOUND, a malformed one VALIDATION
    Given an "upload" token owned by an "admin"
    When I call the tool "languages_get" with {"code":" ES "}
    Then the result "code" equals "es"
    When I call the tool "languages_get" with {"code":"zz"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "languages_get" with {"code":"no spaces"}
    Then the result is an error "VALIDATION"
