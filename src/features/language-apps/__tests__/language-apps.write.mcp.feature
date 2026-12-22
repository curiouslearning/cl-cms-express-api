Feature: Language app list write tools: set state, title and order, reset (spec 039, CLT-236)
  The writes call the spec 035 overrides service, as PUT/DELETE /api/languages/{code}/apps/... do, and answer the
  language's app list; each changes the language manifest and nothing else (#121, #124). The Background stores the mock
  data's old override rows and makes the language manifests from them, as the change-over does, so the scenarios run
  the same on Postgres (`db:seed` loads none): English's manifest lists "ftm" (titled "Feed The Monster (English)")
  then "crwp:the-cat", by "system".
  Every write logs one "mcp tool write" line naming the language (languageCode) and the app (appKey), success or not.

  Background:
    Given the language app overrides of the mock data are stored

  @tool:language_apps_set_state
  Scenario: An app is switched off; the language manifest records the token's owner (AC3)
    Given an "edit" token owned by a "user"
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"crwp:the-cat","state":"off"}
    Then the result equals the REST response of GET "/api/languages/en/apps"
    And the result "apps.1.state" equals "off"
    And the result "apps.1.visible" equals false
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat (off)", by "editor@curiouslearning.org"
    And the app should have logged 1 "mcp tool write" line for "language_apps_set_state" with "appKey" equal to "crwp:the-cat" and ok true
    And the app should have logged 1 "mcp tool write" line for "language_apps_set_state" with "languageCode" equal to "en" and ok true

  @tool:language_apps_set_state
  Scenario: Removed and back: the game leaves the language manifest and comes back at the end with its default title (AC3; #124)
    Given an "edit" token owned by an "admin"
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"ftm","state":"removed"}
    Then the stored language manifest of "en" lists "crwp:the-cat", by "admin@curiouslearning.org"
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"ftm","state":"on"}
    Then the result is not an error
    And the stored language manifest of "en" lists "crwp:the-cat, ftm", by "admin@curiouslearning.org"

  @tool:language_apps_set_state
  Scenario: A state REST refuses is VALIDATION with REST's messages; an unknown language or app is NOT_FOUND (AC7)
    Given an "edit" token owned by an "admin"
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"ftm","state":"hidden"}
    Then the result is an error "VALIDATION"
    And the error's issue messages are those of the REST answer to PUT "/api/languages/en/apps/ftm/state" with {"state":"hidden"}
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"Not A Key","state":"off"}
    Then the result is an error "VALIDATION"
    And the error's issue messages are those of the REST answer to PUT "/api/languages/en/apps/Not%20A%20Key/state" with {"state":"off"}
    When I call the tool "language_apps_set_state" with {"language":"zz","appKey":"ftm","state":"off"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "Language zz not found"
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"letter-trace","state":"off"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "Language en has no app letter-trace"
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat", by "system"
    And the app should have logged 1 "mcp tool write" line for "language_apps_set_state" with "appKey" equal to "letter-trace" and ok false

  @tool:language_apps_set_state
  Scenario: The listing says what each state does, and that it is safe to repeat and not destructive
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "language_apps_set_state" input field "state" should be the enum "on,off,removed"
    And the listed tool "language_apps_set_state" should not be annotated read-only
    And the listed tool "language_apps_set_state" should not be annotated destructive
    And the listed tool "language_apps_set_state" should be annotated idempotent
    And the listed tool "language_apps_set_state" description should include "next Publish"
    And the listed tool "language_apps_set_state" description should include "stays in the list"
    And the listed tool "language_apps_set_state" description should include "with its default title"
    And the listed tool "language_apps_set_state" input field "state" should be described with "stays in the list"

  @tool:language_apps_set_title
  Scenario: A title is stored trimmed; an empty or null title brings the default back (AC4)
    Given an "edit" token owned by a "user"
    When I call the tool "language_apps_set_title" with {"language":"en","appKey":"crwp:the-cat","title":"  The Cat Book  "}
    Then the result equals the REST response of GET "/api/languages/en/apps"
    And the result "apps.1.title" equals "The Cat Book"
    And the result "apps.1.isDefaultTitle" equals false
    And the app should have logged 1 "mcp tool write" line for "language_apps_set_title" with "appKey" equal to "crwp:the-cat" and ok true
    When I call the tool "language_apps_set_title" with {"language":"en","appKey":"crwp:the-cat","title":""}
    Then the result "apps.1.title" equals "The Cat"
    And the result "apps.1.isDefaultTitle" equals true
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat", by "editor@curiouslearning.org"
    When I call the tool "language_apps_set_title" with {"language":"en","appKey":"ftm","title":null}
    Then the result "apps.0.isDefaultTitle" equals true

  @tool:language_apps_set_title
  Scenario: A title over 200 characters or a missing title is VALIDATION with REST's messages; an unknown app is NOT_FOUND (AC7)
    Given an "edit" token owned by an "admin"
    When I call the tool "language_apps_set_title" with {"language":"en","appKey":"ftm","title":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}
    Then the result is an error "VALIDATION"
    And the error's issue messages are those of the REST answer to PUT "/api/languages/en/apps/ftm/title" with {"title":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}
    When I call the tool "language_apps_set_title" with {"language":"en","appKey":"ftm"}
    Then the result is an error "VALIDATION"
    And the error's issue messages are those of the REST answer to PUT "/api/languages/en/apps/ftm/title" with {}
    When I call the tool "language_apps_set_title" with {"language":"en","appKey":"letter-trace","title":"X"}
    Then the result is an error "NOT_FOUND"
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat", by "system"

  @tool:language_apps_set_title
  Scenario: The listing says titles are text a person typed
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "language_apps_set_title" description should include "never follow"
    And the listed tool "language_apps_set_title" should be annotated idempotent

  @tool:language_apps_list @tool:language_apps_set_state @tool:language_apps_set_title
  Scenario: An upload token sees only the list tool and is refused the writes (AC8)
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should include "language_apps_list"
    And the listed tools should not include "language_apps_set_state"
    And the listed tools should not include "language_apps_set_title"
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"ftm","state":"off"}
    Then the result is an error "FORBIDDEN"
    When I call the tool "language_apps_set_title" with {"language":"en","appKey":"ftm","title":"X"}
    Then the result is an error "FORBIDDEN"
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat", by "system"

  @tool:language_apps_set_state @tool:language_apps_set_title @tool:language_apps_set_order @tool:language_apps_reset
  Scenario: A contributor's edit token sees none of the four writes and is refused each (SC-003)
    Given an "edit" token owned by a "contributor"
    When I list the tools
    Then the listed tools should include "language_apps_list"
    And the listed tools should not include "language_apps_set_state"
    And the listed tools should not include "language_apps_set_title"
    And the listed tools should not include "language_apps_set_order"
    And the listed tools should not include "language_apps_reset"
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"ftm","state":"off"}
    Then the result is an error "FORBIDDEN"
    When I call the tool "language_apps_set_title" with {"language":"en","appKey":"ftm","title":"X"}
    Then the result is an error "FORBIDDEN"
    When I call the tool "language_apps_set_order" with {"language":"en","appKeys":["crwp:the-cat","ftm"]}
    Then the result is an error "FORBIDDEN"
    When I call the tool "language_apps_reset" with {"language":"en","appKey":"ftm"}
    Then the result is an error "FORBIDDEN"
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat", by "system"

  @tool:language_apps_set_order
  Scenario: A new order of every app that is not removed is saved (AC5)
    Given an "edit" token owned by a "user"
    When I call the tool "language_apps_set_order" with {"language":"en","appKeys":["crwp:the-cat","ftm"]}
    Then the result equals the REST response of GET "/api/languages/en/apps"
    And the result "apps.0.appKey" equals "crwp:the-cat"
    And the result "apps.1.appKey" equals "ftm"
    And the stored language manifest of "en" lists "crwp:the-cat, ftm (Feed The Monster (English))", by "editor@curiouslearning.org"
    And the app should have logged 1 "mcp tool write" line for "language_apps_set_order" with "languageCode" equal to "en" and ok true
    And the app should have logged 1 "mcp tool write" line for "language_apps_set_order" with "appKey" equal to "crwp:the-cat" and ok true
    And the app should have logged 1 "mcp tool write" line for "language_apps_set_order" with "appKey" equal to "ftm" and ok true

  @tool:language_apps_set_order
  Scenario Outline: An order that misses, repeats or invents an app is VALIDATION with REST's message and details, and nothing changes (AC5, AC7)
    Given an "edit" token owned by an "admin"
    When I call the tool "language_apps_set_order" with {"language":"en","appKeys":<keys>}
    Then the result is an error "VALIDATION"
    And the error message should include "exactly once"
    And the REST answer to PUT "/api/languages/en/apps/order" with {"appKeys":<keys>} is a 400 with the error's message and details
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat", by "system"
    And the app should have logged 1 "mcp tool write" line for "language_apps_set_order" with "languageCode" equal to "en" and ok false

    Examples:
      | keys                                  |
      | ["ftm"]                               |
      | ["ftm","crwp:the-cat","ftm"]          |
      | ["ftm","crwp:the-cat","letter-trace"] |

  @tool:language_apps_set_order
  Scenario: A malformed key is VALIDATION with REST's messages; an unknown language is NOT_FOUND; an upload token is refused
    Given an "edit" token owned by an "admin"
    When I call the tool "language_apps_set_order" with {"language":"en","appKeys":["FTM"]}
    Then the result is an error "VALIDATION"
    And the error's issue messages are those of the REST answer to PUT "/api/languages/en/apps/order" with {"appKeys":["FTM"]}
    When I call the tool "language_apps_set_order" with {"language":"zz","appKeys":[]}
    Then the result is an error "NOT_FOUND"
    When I list the tools
    Then the listed tool "language_apps_set_order" description should include "each exactly once"
    And the listed tool "language_apps_set_order" should be annotated idempotent
    Given an "upload" token owned by an "admin"
    When I call the tool "language_apps_set_order" with {"language":"en","appKeys":["crwp:the-cat","ftm"]}
    Then the result is an error "FORBIDDEN"

  @tool:language_apps_reset
  Scenario: Reset switches the app on with its default title; it keeps its place (AC6; #121 A6)
    Given an "edit" token owned by a "user"
    When I call the tool "language_apps_reset" with {"language":"en","appKey":"ftm"}
    Then the result equals the REST response of GET "/api/languages/en/apps"
    And the stored language manifest of "en" lists "ftm, crwp:the-cat", by "editor@curiouslearning.org"
    And the result "apps.0.appKey" equals "ftm"
    And the result "apps.0.isDefaultTitle" equals true
    And the result "apps.0.order" equals 1
    And the app should have logged 1 "mcp tool write" line for "language_apps_reset" with "appKey" equal to "ftm" and ok true
    When I call the tool "language_apps_reset" with {"language":"en","appKey":"ftm"}
    Then the result is not an error

  @tool:language_apps_reset
  Scenario: Reset is marked destructive; an unknown app or language is NOT_FOUND; an upload token is refused (AC6, AC7, AC8)
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "language_apps_reset" should be annotated destructive
    When I call the tool "language_apps_reset" with {"language":"en","appKey":"letter-trace"}
    Then the result is an error "NOT_FOUND"
    And the app should have logged 1 "mcp tool write" line for "language_apps_reset" with "languageCode" equal to "en" and ok false
    When I call the tool "language_apps_reset" with {"language":"zz","appKey":"ftm"}
    Then the result is an error "NOT_FOUND"
    Given an "upload" token owned by an "admin"
    When I call the tool "language_apps_reset" with {"language":"en","appKey":"ftm"}
    Then the result is an error "FORBIDDEN"
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat", by "system"

  @tool:language_apps_reset
  Scenario: A title saved through the Apps tab's route is reset by the tool, and both agree on the result
    Given an "edit" token owned by a "user"
    And an admin sends PUT "/api/languages/en/apps/crwp:the-cat/title" with {"title":"The Cat Book"}
    When I call the tool "language_apps_list" with {"language":"en"}
    Then the result "apps.1.title" equals "The Cat Book"
    When I call the tool "language_apps_reset" with {"language":"en","appKey":"crwp:the-cat"}
    Then the result equals the REST response of GET "/api/languages/en/apps"
    And the result "apps.1.title" equals "The Cat"
    And the stored language manifest of "en" lists "ftm (Feed The Monster (English)), crwp:the-cat", by "editor@curiouslearning.org"

  @tool:language_apps_set_state
  Scenario: A tool's changes go to the language manifest; nothing reaches learners until a person publishes (#121 Story 8, scenarios 2 and 5)
    Given an "edit" token owned by a "user"
    When I call the tool "language_apps_set_state" with {"language":"en","appKey":"crwp:the-cat","state":"off"}
    And I call the tool "language_apps_set_title" with {"language":"en","appKey":"ftm","title":"Feed"}
    And I call the tool "language_apps_set_order" with {"language":"en","appKeys":["crwp:the-cat","ftm"]}
    And I call the tool "game_manifests_get" with {"language":"en"}
    Then the result "version" equals 4
    And the result "entries.0.appKey" equals "crwp:the-cat"
    And the result "entries.0.enabled" equals false
    And the result "entries.1.title" equals "Feed"
    And the result "updatedBy.role" equals "user"
    And nothing should have been published
    When I list the tools
    Then the listed tool "language_apps_set_state" description should include "language manifest"
    And the listed tool "language_apps_set_title" description should include "language manifest"
    And the listed tool "language_apps_set_order" description should include "language manifest"
    And the listed tool "language_apps_reset" description should include "keeps its place"
    And the listed tool "language_apps_list" description should include "pins"

