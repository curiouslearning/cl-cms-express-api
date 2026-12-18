Feature: Requirements admin tools: save, dry-run, import and activate a game's asset requirements (Git Issue #113)
  An `edit` token whose owner is an admin writes a game engine's or a book's asset requirements as an admin does on
  REST: the tools call the requirements service the `/api/requirements` routes use, so a list follows REST's rules (a
  list's first version is in force at once, later ones wait for an activation; a save from an older version is a
  conflict; a file equal to a version saves nothing). A user's or a contributor's token neither sees nor can call
  them. In the mock data Curious Reader (crwp) has no list and a book "the-cat".

  @tool:requirements_save
  Scenario Outline: An admin's first save is version 1, in force at once, as REST answers it
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_save" with <scope plus>"note":"Reader","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the result is not an error
    And the result "revision" equals 1
    And the result "active" equals true
    And the result "source" equals "admin"
    And the result equals the REST response of GET "<base>/versions/1"
    And the REST response of GET "<base>" has "revision" equal to 1
    And the app should have logged 1 "mcp tool write" line for "requirements_save" with "engineSlug" equal to "crwp" and ok true

    Examples:
      | scope plus                              | base                                 |
      | {"engineSlug":"crwp",                   | /api/requirements/crwp               |
      | {"engineSlug":"crwp","coreSlug":"the-cat", | /api/requirements/crwp/cores/the-cat |

  @tool:requirements_save
  Scenario: A save from a version that is no longer the latest is a CONFLICT with REST's message and details
    Given an "edit" token owned by an "admin"
    And an admin sends POST "/api/requirements/crwp" with {"note":"First","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    And an admin sends POST "/api/requirements/crwp" with {"note":"Second","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":2}],"baseRevision":1}
    When I call the tool "requirements_save" with {"engineSlug":"crwp","note":"Late","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}],"baseRevision":1}
    Then the result is an error "CONFLICT"
    And the error message should include "its latest version is now 2"
    And the REST answer to POST "/api/requirements/crwp" with {"note":"Late","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}],"baseRevision":1} is a 409 with the error's message and details

  @tool:requirements_save
  Scenario: A rule key used twice is VALIDATION with REST's message and details, and nothing is saved
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_save" with {"engineSlug":"crwp","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1},{"key":"letters","label":"Again","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the result is an error "VALIDATION"
    And the error message should include "is used twice"
    And the REST answer to POST "/api/requirements/crwp" with {"rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1},{"key":"letters","label":"Again","assetType":"grapheme","filter":{},"minCount":1}]} is a 400 with the error's message and details
    And the REST status of GET "/api/requirements/crwp" is 404

  @tool:requirements_save
  Scenario: A rule REST's schema refuses is refused, and an unknown engine is NOT_FOUND pointing to engines_list
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_save" with {"engineSlug":"crwp","rules":[{"key":"Bad Key","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the result is an error "VALIDATION"
    And the error details should include "Use lower-case letters, digits and dashes"
    When I call the tool "requirements_save" with {"engineSlug":"nope","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the result is an error "NOT_FOUND"
    And the error message should include "engines_list"
    And the error message should not include "languages_list"

  @tool:requirements_save
  Scenario: A user's edit token neither sees nor can call the requirements writes, as REST refuses an editor
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tools should not include "requirements_save"
    When I call the tool "requirements_save" with {"engineSlug":"crwp","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the result is an error "FORBIDDEN"
    And the REST status of GET "/api/requirements/crwp" is 404

  @tool:requirements_activate
  Scenario: A later version waits until it is activated; then requirements_get answers it
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_save" with {"engineSlug":"crwp","note":"First","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    And I call the tool "requirements_save" with {"engineSlug":"crwp","note":"Second","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":2}],"baseRevision":1}
    Then the result "active" equals false
    When I call the tool "requirements_get" with {"engineSlug":"crwp"}
    Then the result "revision" equals 1
    When I call the tool "requirements_activate" with {"engineSlug":"crwp","revision":2}
    Then the result "active" equals true
    And the result equals the REST response of GET "/api/requirements/crwp/versions/2"
    When I call the tool "requirements_get" with {"engineSlug":"crwp"}
    Then the result "revision" equals 2
    And the app should have logged 1 "mcp tool write" line for "requirements_activate" with "engineSlug" equal to "crwp" and ok true

  @tool:requirements_activate
  Scenario: A version that does not exist is NOT_FOUND
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_activate" with {"engineSlug":"crwp","coreSlug":"the-cat","revision":3}
    Then the result is an error "NOT_FOUND"
    And the error message should include "No version 3"

  @tool:requirements_activate
  Scenario Outline: An unknown version of a real <scope> is NOT_FOUND with no next step pointing elsewhere
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_activate" with <input>
    Then the result is an error "NOT_FOUND"
    And the error message should include "No version 7"
    And the error message should not include "engines_list"
    And the error message should not include "languages_list"

    Examples:
      | scope  | input                                                     |
      | engine | {"engineSlug":"crwp","revision":7}                        |
      | book   | {"engineSlug":"crwp","coreSlug":"the-cat","revision":7}   |

  @tool:requirements_activate
  Scenario: The activate tool is listed as idempotent and not destructive, as a list in force is never served to the apps
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "requirements_activate" should be annotated idempotent
    And the listed tool "requirements_activate" should not be annotated destructive

  @tool:requirements_dry_run
  Scenario Outline: An unsaved list is checked as POST …/dry-run checks it, and nothing is stored
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_dry_run" with <scope plus>"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the result is not an error
    And the result equals the REST response of POST "<base>/dry-run" with {"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    And the REST status of GET "<base>" is 404
    And the app should have logged 1 "mcp tool write" line for "requirements_dry_run" with "engineSlug" equal to "crwp" and ok true

    Examples:
      | scope plus                                 | base                                 |
      | {"engineSlug":"crwp",                      | /api/requirements/crwp               |
      | {"engineSlug":"crwp","coreSlug":"the-cat", | /api/requirements/crwp/cores/the-cat |

  @tool:requirements_dry_run
  Scenario: A dry run for an unknown language is NOT_FOUND, as REST answers it
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_dry_run" with {"engineSlug":"crwp","language":"zz-none","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the result is an error "NOT_FOUND"
    And the error message should include "languages_list"
    And the error message should not include "engines_list"
    And the REST status of POST "/api/requirements/crwp/dry-run" with {"language":"zz-none","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]} is 404

  @tool:requirements_import
  Scenario: A requirements file is imported as POST …/import imports it; the same file again saves nothing
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_import" with {"engineSlug":"crwp","file":{"formatVersion":1,"note":"File","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}}
    Then the result "created" equals true
    And the result "revision" equals 1
    And the result "source" equals "import"
    And the result "active" equals true
    And apart from "created", the result matches the REST response of GET "/api/requirements/crwp/versions/1"
    When I call the tool "requirements_import" with {"engineSlug":"crwp","file":{"formatVersion":1,"note":"Again","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}}
    Then the result "created" equals false
    And the result "revision" equals 1
    And the app should have logged 2 "mcp tool write" lines for "requirements_import" with "engineSlug" equal to "crwp" and ok true

  @tool:requirements_import
  Scenario: A file of another format is refused
    Given an "edit" token owned by an "admin"
    When I call the tool "requirements_import" with {"engineSlug":"crwp","coreSlug":"the-cat","file":{"formatVersion":2,"rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}}
    Then the result is an error "VALIDATION"
    And the REST status of GET "/api/requirements/crwp/cores/the-cat" is 404
