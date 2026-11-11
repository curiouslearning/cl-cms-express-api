Feature: languages_change_status, built from the language status machine (spec 022 T005)
  Every move of the machine is open to AI clients, retire and reactivate included; a refused move names the allowed ones.

  @tool:languages_change_status
  Scenario: A new language walks through every move of the machine
    Given an "edit" token owned by a "user"
    When I call the tool "languages_create" with {"code":"de","displayName":"German"}
    And I call the tool "languages_change_status" with {"code":"de","status":"active"}
    Then the result "status" equals "active"
    And the result "allowedTransitions" equals ["draft","retired"]
    And the result equals the REST response of GET "/api/languages/de"
    When I call the tool "languages_change_status" with {"code":"de","status":"draft"}
    Then the result "status" equals "draft"
    And the result "allowedTransitions" equals ["active","retired"]
    When I call the tool "languages_change_status" with {"code":"de","status":"retired"}
    Then the result "status" equals "retired"
    And the result "allowedTransitions" equals ["active"]
    When I call the tool "languages_change_status" with {"code":"de","status":"active"}
    Then the result "status" equals "active"
    When I call the tool "languages_change_status" with {"code":"de","status":"retired"}
    Then the result "status" equals "retired"
    And the app should have logged 5 "mcp tool write" lines for "languages_change_status" with "languageCode" equal to "de" and ok true

  @tool:languages_change_status
  Scenario: A move the machine refuses is a CONFLICT that names the allowed moves
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_change_status" with {"code":"es","status":"retired"}
    Then the result "status" equals "retired"
    When I call the tool "languages_change_status" with {"code":"es","status":"draft"}
    Then the result is an error "CONFLICT"
    And the error message should include "from retired to draft"
    And the error message should include "From retired it can move to: active (Reactivate)"
    And the error details should include "{"from":"retired","to":"draft","allowed":["active"]}"
    And the app should have logged 1 "mcp tool write" line for "languages_change_status" with "languageCode" equal to "es" and ok false
    When I call the tool "languages_get" with {"code":"es"}
    Then the result "status" equals "retired"

  @tool:languages_change_status
  Scenario Outline: An unknown status is VALIDATION and an unknown language NOT_FOUND
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_change_status" with <input>
    Then the result is an error "<code>"

    Examples:
      | input                                | code       |
      | {"code":"es","status":"archived"}    | VALIDATION |
      | {"code":"es"}                        | VALIDATION |
      | {"code":"zz","status":"active"}      | NOT_FOUND  |

  @tool:languages_change_status
  Scenario: The listing describes the machine and what retiring does; retiring is not destructive
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "languages_change_status" should not be annotated read-only
    And the listed tool "languages_change_status" should not be annotated destructive
    And the listed tool "languages_change_status" description should include "draft → active (Activate)"
    And the listed tool "languages_change_status" description should include "retired → active (Reactivate)"
    And the listed tool "languages_change_status" description should include "active → retired (Retire: A language with content is retired, not deleted"
    And the listed tool "languages_change_status" description should include "content, existing manifests and published output are untouched"
    And the listed tool "languages_change_status" description should include "reversible"
    And the listed tool "languages_change_status" input field "status" should be the enum "draft,active,retired"

  @tool:languages_change_status
  Scenario: An upload token does not see it and is refused
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "languages_change_status"
    When I call the tool "languages_change_status" with {"code":"es","status":"retired"}
    Then the result is an error "FORBIDDEN"

  @tool:languages_change_status
  Scenario: Moving a language to the status it already has is a CONFLICT naming the allowed moves (T010)
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_change_status" with {"code":"es","status":"active"}
    Then the result is an error "CONFLICT"
    And the error message should include "From active it can move to: draft (Move to setup), retired (Retire)"
    And the error details should include "{"from":"active","to":"active","allowed":["draft","retired"]}"
