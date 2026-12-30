Feature: Languages write tools: create (with seeding), update, seed from the template, delete (spec 022 T004, T006)
  Every write logs one "mcp tool write" line naming the language (languageCode), success or not.

  @tool:languages_create
  Scenario: A language is created as a draft, without seeding unless asked
    Given an "edit" token owned by a "user"
    When I call the tool "languages_create" with {"code":"de","displayName":"German","displayNameNative":"Deutsch"}
    Then the result "language" matches the REST response of GET "/api/languages/de"
    And the result "language.status" equals "draft"
    And the result "language.script" equals "Latin"
    And the result "language.direction" equals "ltr"
    And the result "language.allowedTransitions" equals ["active","retired"]
    And the result "seeded" equals null
    And the app should have logged 1 "mcp tool write" line for "languages_create" with "languageCode" equal to "de" and ok true

  @tool:languages_create
  Scenario: Created and seeded from the English template in one call
    Given an "edit" token owned by an "admin"
    And an admin sends POST "/api/words" with {"languageCode":"en","text":"cat","segments":[]}
    And an admin sends POST "/api/words" with {"languageCode":"en","text":"dog","segments":[]}
    And an admin sends POST "/api/sentences" with {"languageCode":"en","text":"I see a cat."}
    When I call the tool "languages_create" with {"code":"de","displayName":"German","script":"Latin","direction":"ltr","seedFromTemplate":true}
    Then the result "seeded" equals {"words":2,"sentences":1}
    And the result "language.status" equals "draft"
    And the result "language.counts" equals {"graphemes":0,"phonemes":0,"words":2,"sentences":1}
    And the result "language" matches the REST response of GET "/api/languages/de"

  @tool:languages_create
  Scenario: A status cannot be given: the input is refused and nothing is created
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_create" with {"code":"de","displayName":"German","status":"active"}
    Then the result is an error "VALIDATION"
    And the error details should include "status"
    When I call the tool "languages_get" with {"code":"de"}
    Then the result is an error "NOT_FOUND"

  @tool:languages_create
  Scenario: A code that exists is a CONFLICT, logged with ok false
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_create" with {"code":"es","displayName":"Spanish again"}
    Then the result is an error "CONFLICT"
    And the error message should include "already exists"
    And the app should have logged 1 "mcp tool write" line for "languages_create" with "languageCode" equal to "es" and ok false

  @tool:languages_create
  Scenario: The listing warns that the code is permanent, and a script or direction outside the lists is refused
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "languages_create" description should include "The code cannot be changed later"
    And the listed tool "languages_create" should not be annotated read-only
    When I call the tool "languages_create" with {"code":"de","displayName":"German","script":"Klingon"}
    Then the result is an error "VALIDATION"
    When I call the tool "languages_create" with {"code":"de","displayName":"German","direction":"ttb"}
    Then the result is an error "VALIDATION"

  @tool:languages_update
  Scenario: Names, description, script and direction are updated
    Given an "edit" token owned by a "user"
    When I call the tool "languages_update" with {"code":"haitian-creole","displayName":"Kreyòl","description":"Pilot","script":"Arabic","direction":"rtl"}
    Then the result equals the REST response of GET "/api/languages/haitian-creole"
    And the result "displayName" equals "Kreyòl"
    And the result "description" equals "Pilot"
    And the result "script" equals "Arabic"
    And the result "direction" equals "rtl"
    And the result "status" equals "active"
    And the app should have logged 1 "mcp tool write" line for "languages_update" with "languageCode" equal to "haitian-creole" and ok true

  @tool:languages_update
  Scenario Outline: The status and the code cannot be changed, and an unknown language is NOT_FOUND
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_update" with <input>
    Then the result is an error "<code>"

    Examples:
      | input                                  | code       |
      | {"code":"es","status":"retired"}       | VALIDATION |
      | {"code":"es","newCode":"spa"}          | VALIDATION |
      | {"displayName":"No code"}              | VALIDATION |
      | {"code":"zz","displayName":"Nobody"}   | NOT_FOUND  |

  @tool:languages_create @tool:languages_update
  Scenario: An upload token and a contributor's edit token see neither tool and are refused both
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "languages_create"
    And the listed tools should not include "languages_update"
    When I call the tool "languages_create" with {"code":"de","displayName":"German"}
    Then the result is an error "FORBIDDEN"
    Given an "edit" token owned by a "contributor"
    When I call the tool "languages_update" with {"code":"es","displayName":"X"}
    Then the result is an error "FORBIDDEN"

  @tool:languages_seed_from_template
  Scenario: A draft language is seeded from the English template, and seeding again creates nothing
    Given an "edit" token owned by a "user"
    And an admin sends POST "/api/words" with {"languageCode":"en","text":"cat","segments":[]}
    And an admin sends POST "/api/sentences" with {"languageCode":"en","text":"I see a cat."}
    When I call the tool "languages_create" with {"code":"de","displayName":"German"}
    And I call the tool "languages_seed_from_template" with {"code":"de"}
    Then the result equals {"words":1,"sentences":1}
    When I call the tool "languages_seed_from_template" with {"code":"de"}
    Then the result equals {"words":0,"sentences":0}
    When I call the tool "languages_get" with {"code":"de"}
    Then the result "counts" equals {"graphemes":0,"phonemes":0,"words":1,"sentences":1}
    And the app should have logged 2 "mcp tool write" lines for "languages_seed_from_template" with "languageCode" equal to "de" and ok true

  @tool:languages_seed_from_template
  Scenario: Only a language in setup is seeded; an unknown one is NOT_FOUND
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_seed_from_template" with {"code":"es"}
    Then the result is an error "CONFLICT"
    And the error message should include "is not in setup"
    And the app should have logged 1 "mcp tool write" line for "languages_seed_from_template" with "languageCode" equal to "es" and ok false
    When I call the tool "languages_seed_from_template" with {"code":"zz"}
    Then the result is an error "NOT_FOUND"

  @tool:languages_seed_from_template
  Scenario: Seeding is safe to repeat and is not destructive
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "languages_seed_from_template" should be annotated idempotent
    And the listed tool "languages_seed_from_template" should not be annotated destructive

  @tool:languages_delete
  Scenario: A language without content is deleted
    Given an "edit" token owned by a "user"
    When I call the tool "languages_delete" with {"code":"haitian-creole"}
    Then the result equals {"deleted":true,"code":"haitian-creole"}
    And the app should have logged 1 "mcp tool write" line for "languages_delete" with "languageCode" equal to "haitian-creole" and ok true
    When I call the tool "languages_get" with {"code":"haitian-creole"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "languages_delete" with {"code":"haitian-creole"}
    Then the result is an error "NOT_FOUND"

  @tool:languages_delete
  Scenario: The delete names the reviewers it took the language from in the audit log (review of #178)
    Given an "edit" token owned by a "user"
    And an admin sends POST "/api/users" with {"email":"reviewer@example.org","role":"asset-reviewer","reviewLanguages":["haitian-creole"]}
    When I call the tool "languages_delete" with {"code":"haitian-creole"}
    Then the result equals {"deleted":true,"code":"haitian-creole"}
    And the audit log's change "languages_delete" should name "haitian-creole" and the user "reviewer@example.org"

  @tool:languages_delete
  Scenario: The delete names the groups that listed a manifest of the language in the audit log (Git Issue #65)
    Given an "edit" token owned by a "user"
    And an admin sends POST "/api/game-manifests" with {"purpose":"pilot","langCode":"haitian-creole","name":"Creole pilot"}
    And I remember the REST response field "id" as "pilot"
    And an admin sends POST "/api/groups" with {"code":"pilot-south","name":"South"}
    And I remember the REST response field "id" as "group"
    And an admin sends PUT "/api/groups/{{group}}/manifests/{{pilot}}" with {}
    When I call the tool "languages_delete" with {"code":"haitian-creole"}
    Then the result equals {"deleted":true,"code":"haitian-creole"}
    And the audit log should hold one change "languages_delete" whose records include "haitian-creole", "{{group}}"

  @tool:languages_delete
  Scenario: A language in use is not deleted: the error says to retire it instead
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_delete" with {"code":"en"}
    Then the result is an error "CONFLICT"
    And the error message should include "cannot be deleted; retire it instead"
    And the app should have logged 1 "mcp tool write" line for "languages_delete" with "languageCode" equal to "en" and ok false
    When I call the tool "languages_get" with {"code":"en"}
    Then the result is not an error

  @tool:languages_delete
  Scenario: A language whose library has words is in use too, even while in setup
    Given an "edit" token owned by an "admin"
    And an admin sends POST "/api/words" with {"languageCode":"en","text":"cat","segments":[]}
    When I call the tool "languages_create" with {"code":"de","displayName":"German","seedFromTemplate":true}
    And I call the tool "languages_delete" with {"code":"de"}
    Then the result is an error "CONFLICT"
    And the error message should include "retire it instead"

  @tool:languages_delete
  Scenario: Deleting is destructive, and an upload token neither sees nor calls it
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "languages_delete" should be annotated destructive
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "languages_delete"
    And the listed tools should not include "languages_seed_from_template"
    When I call the tool "languages_delete" with {"code":"haitian-creole"}
    Then the result is an error "FORBIDDEN"

  @tool:languages_update
  Scenario: An update with only the code changes nothing and answers the language (T010)
    Given an "edit" token owned by an "admin"
    When I call the tool "languages_update" with {"code":"es"}
    Then the result equals the REST response of GET "/api/languages/es"
    And the result "displayName" equals "Spanish"
    And the result "displayNameNative" equals "Español"

  @tool:languages_create
  Scenario: A taken code with seedFromTemplate is a CONFLICT and nothing is seeded (T010)
    Given an "edit" token owned by an "admin"
    And an admin sends POST "/api/words" with {"languageCode":"en","text":"cat","segments":[]}
    When I call the tool "languages_create" with {"code":"es","displayName":"Spanish again","seedFromTemplate":true}
    Then the result is an error "CONFLICT"
    And the error message should include "already exists"
    And the error message should not include "was created as a draft"
    When I call the tool "languages_get" with {"code":"es"}
    Then the result "counts.words" equals 0
