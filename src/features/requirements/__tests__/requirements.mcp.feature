Feature: Requirements read tools: a game's list in force and its check in one language (CLT-159, PIN P3)
  The two tools call the requirements service, so they answer what the REST reads answer. Saving, activating, dry runs
  and imports are admin tools (requirements.write.mcp.feature, Git Issue #113). In the mock data Feed The Monster (ftm)
  has its built-in draft list and Curious Reader (crwp) has none until an admin saves one.

  @tool:requirements_get
  Scenario: FTM's built-in draft, as GET /api/requirements/ftm answers it
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_get" with {"engineSlug":"ftm"}
    Then the result equals the REST response of GET "/api/requirements/ftm"
    And the result "source" equals "built-in"
    And the result "revision" equals null

  @tool:requirements_get
  Scenario: An upload token can call it, and it is read-only
    Given an "upload" token owned by a "contributor"
    When I list the tools
    Then the listed tool "requirements_get" should be annotated read-only
    And the listed tool "requirements_check" should be annotated read-only

  @tool:requirements_get
  Scenario: A list an admin saved, with its version, date and author, as REST answers it
    Given an "upload" token owned by a "contributor"
    And an admin sends POST "/api/requirements/crwp" with {"note":"Reader books","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    When I call the tool "requirements_get" with {"engineSlug":"crwp"}
    Then the result equals the REST response of GET "/api/requirements/crwp"
    And the result "revision" equals 1
    And the result "source" equals "admin"
    And the result "savedAt" is a string
    And the result "savedBy" equals "admin@curiouslearning.org"

  @tool:requirements_get
  Scenario Outline: No list, or an unknown engine or book, is NOT_FOUND with a next step
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_get" with <input>
    Then the result is an error "NOT_FOUND"
    And the error message should include "engines_list"
    And the error message should not include "assets"

    Examples:
      | input                                       |
      | {"engineSlug":"crwp"}                       |
      | {"engineSlug":"crwp","coreSlug":"the-cat"}  |
      | {"engineSlug":"nope"}                       |

  @tool:requirements_get
  Scenario Outline: A missing engine, or anything else, is a VALIDATION error
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_get" with <input>
    Then the result is an error "VALIDATION"

    Examples:
      | input                                   |
      | {}                                      |
      | {"engineSlug":""}                       |
      | {"engineSlug":"ftm","language":"en"}    |

  @tool:requirements_check
  Scenario: FTM English, as GET /api/requirements/ftm/check?language=en answers it
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_check" with {"engineSlug":"ftm","language":"en"}
    Then the result equals the REST response of GET "/api/requirements/ftm/check?language=en"
    And the result "languageCode" equals "en"
    And the result "engineList.source" equals "built-in"

  @tool:requirements_check
  Scenario Outline: A game, or a book, without any list answers no-requirements, not an error
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_check" with <input>
    Then the result "status" equals "no-requirements"
    And the result equals the REST response of GET "<url>"

    Examples:
      | input                                                        | url                                                    |
      | {"engineSlug":"crwp","language":"en"}                        | /api/requirements/crwp/check?language=en               |
      | {"engineSlug":"crwp","coreSlug":"the-cat","language":"en"}   | /api/requirements/crwp/cores/the-cat/check?language=en |

  @tool:requirements_check
  Scenario: A book without a list of its own is checked against its engine's list
    Given an "upload" token owned by a "contributor"
    And an admin sends POST "/api/requirements/crwp" with {"note":"Reader books","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    When I call the tool "requirements_check" with {"engineSlug":"crwp","coreSlug":"the-cat","language":"en"}
    Then the result equals the REST response of GET "/api/requirements/crwp/cores/the-cat/check?language=en"
    And the result "engineList.revision" equals 1
    And the result "coreList" equals null
    And the result "rules.0.origin" equals "engine"

  @tool:requirements_check
  Scenario Outline: An unknown engine, book or language is NOT_FOUND with a next step
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_check" with <input>
    Then the result is an error "NOT_FOUND"
    And the error message should include "languages_list"

    Examples:
      | input                                                        |
      | {"engineSlug":"ftm","language":"xx"}                         |
      | {"engineSlug":"nope","language":"en"}                        |
      | {"engineSlug":"crwp","coreSlug":"no-such-book","language":"en"} |

  @tool:requirements_check
  Scenario Outline: A missing or empty language, or anything else, is a VALIDATION error
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_check" with <input>
    Then the result is an error "VALIDATION"

    Examples:
      | input                                               |
      | {"engineSlug":"ftm"}                                |
      | {"engineSlug":"ftm","language":""}                  |
      | {"engineSlug":"ftm","language":"en","rules":[]}     |

  # Spec 086 (issue #86): what a game still needs in a language, from the same check, with the language's app entry.

  @tool:requirements_list_missing
  Scenario: Any token can list it; it is read-only and its description names images
    Given an "upload" token owned by a "contributor"
    When I list the tools
    Then the listed tool "requirements_list_missing" should be annotated read-only
    And the listed tool "requirements_list_missing" should be annotated idempotent
    And the listed tool "requirements_list_missing" should not be annotated destructive
    And the listed tool "requirements_list_missing" description should include "images"
    And the listed tool "requirements_list_missing" description should include "Sounds are phonemes"
    And the listed tool "requirements_list_missing" output field "byType.short" should be described with "upper bound"

  @tool:requirements_list_missing
  Scenario: FTM English: the gaps of GET /api/requirements/ftm/check?language=en, with FTM's app entry
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_list_missing" with {"engineSlug":"ftm","language":"en"}
    Then the gaps in the result agree with the REST check of GET "/api/requirements/ftm/check?language=en", capped at 50
    And the result "languageCode" equals "en"
    And the result "coreSlug" equals null
    And the result "app.appKey" equals "ftm"
    And the result "byType" equals [{"assetType":"grapheme","short":32,"missingAudio":26,"failingItems":26},{"assetType":"word","short":180,"missingAudio":0,"failingItems":0}]

  @tool:requirements_list_missing
  Scenario: A book engine called without a book has no app: its apps are keyed by book (Git Issue #86 review)
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_list_missing" with {"engineSlug":"crwp","language":"en"}
    Then the result "engineSlug" equals "crwp"
    And the result "coreSlug" equals null
    And the result "app" equals null
    When I list the tools
    Then the listed tool "requirements_list_missing" output field "app" should be described with "pass coreSlug for a book engine"
    When I call the tool "requirements_list_missing" with {"engineSlug":"crwp","coreSlug":"the-cat","language":"en"}
    Then the result "app.appKey" equals "crwp:the-cat"

  @tool:requirements_list_missing
  Scenario: At most maxItemsPerRule failing items per rule, with the full count
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_list_missing" with {"engineSlug":"ftm","language":"en","maxItemsPerRule":1}
    Then the gaps in the result agree with the REST check of GET "/api/requirements/ftm/check?language=en", capped at 1
    And the result "rules.0.failing" has 1 item
    And the result "rules.0.failingTotal" equals 26
    And the result "rules.0.failingTruncated" equals true

  @tool:requirements_list_missing
  Scenario: A book without a list of its own: its engine's gaps, with the book's app entry
    Given an "upload" token owned by a "contributor"
    And an admin sends POST "/api/requirements/crwp" with {"note":"Reader books","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":500,"validations":[{"type":"audioRequired","severity":"blocking"}]}]}
    When I call the tool "requirements_list_missing" with {"engineSlug":"crwp","coreSlug":"the-cat","language":"en"}
    Then the gaps in the result agree with the REST check of GET "/api/requirements/crwp/cores/the-cat/check?language=en", capped at 50
    And the result "rules" has 1 item
    And the result "app.appKey" equals "crwp:the-cat"

  @tool:requirements_list_missing
  Scenario: A language with no pack of the game answers app null
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_list_missing" with {"engineSlug":"crwp","coreSlug":"my-family","language":"en"}
    Then the result "app" equals null

  @tool:requirements_list_missing
  Scenario Outline: A game, or a book, without any list answers no-requirements with no gaps
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_list_missing" with <input>
    Then the result "status" equals "no-requirements"
    And the result "rules" has 0 items
    And the result "byType" has 0 items

    Examples:
      | input                                                        |
      | {"engineSlug":"crwp","language":"en"}                        |
      | {"engineSlug":"crwp","coreSlug":"the-cat","language":"en"}   |

  @tool:requirements_list_missing
  Scenario Outline: Missing data: an unknown engine, book or language is NOT_FOUND with a next step
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_list_missing" with <input>
    Then the result is an error "NOT_FOUND"
    And the error message should include "languages_list"

    Examples:
      | input                                                           |
      | {"engineSlug":"ftm","language":"xx"}                            |
      | {"engineSlug":"nope","language":"en"}                           |
      | {"engineSlug":"crwp","coreSlug":"no-such-book","language":"en"} |

  @tool:requirements_list_missing
  Scenario Outline: Missing data: a missing language, a bad cap, or anything else, is a VALIDATION error
    Given an "upload" token owned by a "contributor"
    When I call the tool "requirements_list_missing" with <input>
    Then the result is an error "VALIDATION"

    Examples:
      | input                                                        |
      | {"engineSlug":"ftm"}                                         |
      | {"engineSlug":"","language":"en"}                            |
      | {"engineSlug":"ftm","language":"en","maxItemsPerRule":0}     |
      | {"engineSlug":"ftm","language":"en","maxItemsPerRule":201}   |
      | {"engineSlug":"ftm","language":"en","maxItemsPerRule":1.5}   |
      | {"engineSlug":"ftm","language":"en","rules":[]}              |

  @tool:requirements_list_missing
  Scenario: The app entry comes from the language manifest (#121 T018)
    Given an "upload" token owned by a "contributor"
    And I call the tool "game_manifests_get" with {"language":"en"}
    And I remember the result field "id" as "en"
    And an admin sends PATCH "/api/game-manifests/{{en}}/entries/ftm" with {"enabled":false}
    When I call the tool "requirements_list_missing" with {"engineSlug":"ftm","language":"en"}
    Then the result "app.appKey" equals "ftm"
    And the result "app.state" equals "off"
    And the result "app.visible" equals false
