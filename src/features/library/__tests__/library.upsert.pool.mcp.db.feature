Feature: library_upsert_assets on Postgres: pool, import lock and row locks (spec 021, research R19; Postgres only)
  Applies must never starve the connection pool, an import lock held elsewhere refuses at once instead of queueing,
  and a REST edit that arrives while an apply holds its row locks waits and is kept.

  @tool:library_upsert_assets
  Scenario: Four applies on a three-connection pool all finish and REST keeps answering
    Given the app is rebuilt with {"poolMax":3,"upsert":{"concurrency":1}}
    And an "edit" token owned by a "user"
    When I apply all of these upserts at once, with a REST read alongside: [{"language":"en","type":"syllable","items":[{"text":"ba"}]},{"language":"en","type":"syllable","items":[{"text":"be"}]},{"language":"es","type":"syllable","items":[{"text":"bi"}]},{"language":"es","type":"syllable","items":[{"text":"bo"}]}]
    Then every one of those upserts applied or was refused with a CONFLICT
    And the REST read answered 200
    And those upserts finished within 4000 ms

  @tool:library_upsert_assets
  Scenario: Applies on a three-connection pool run one import transaction at a time, so at most 2 x MCP_UPSERT_CONCURRENCY connections (CLT-163)
    Given the app is rebuilt with {"poolMax":3,"upsert":{"concurrency":1}}
    And an "edit" token owned by a "user"
    And every apply spends 100 ms inside its transaction
    And the app's import transactions are counted
    When I apply all of these upserts at once: [{"language":"en","type":"syllable","items":[{"text":"ba"}]},{"language":"en","type":"syllable","items":[{"text":"be"}]},{"language":"es","type":"syllable","items":[{"text":"bi"}]},{"language":"es","type":"syllable","items":[{"text":"bo"}]}]
    Then every one of those upserts applied or was refused with a CONFLICT
    And the app never had more than 1 import transaction open at once

  @tool:library_upsert_assets
  Scenario: An apply for a language whose import lock is held elsewhere is CONFLICT at once
    Given an "edit" token owned by a "user"
    And another connection holds the import lock of "en"
    When I apply the upsert {"language":"en","type":"syllable","items":[{"text":"ba"}]}
    Then the result is an error "CONFLICT"
    And the error message should include "An import for en is already running; try again shortly"
    When I call the tool "library_get_asset" with {"key":"en.syllable.ba"}
    Then the result is an error "NOT_FOUND"
    When the other connection releases the import lock
    And I apply the upsert {"language":"en","type":"syllable","items":[{"text":"ba"}]}
    Then the result "applied" equals true

  @tool:library_upsert_assets
  Scenario: A REST edit that arrives while the apply holds its locks waits, then goes through and is kept
    Given an "edit" token owned by a "user"
    And I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a pet"}]}
    And I remember the result field "created.0.id" as "cat"
    And a REST edit of "/api/words/{{cat}}" with {"gloss":"edited in the CMS"} arrives while the upsert holds its locks
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a pet","tags":["x"]}]}
    Then the result "changed" has 1 items
    And the REST edit waited for the apply and then went through
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result "gloss" equals "edited in the CMS"
    And the result "tags" equals ["x"]
