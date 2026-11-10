Feature: library_upsert_assets applies one at a time per process (spec 021, research R19)
  An apply holds two database connections, so applies wait for a gate before their transaction opens (MCP_UPSERT_CONCURRENCY,
  default 1). One that waits longer than the limit is refused with CONFLICT and writes nothing; dry runs are never gated.

  @tool:library_upsert_assets
  Scenario: An apply that waits too long for its turn is CONFLICT and writes nothing
    Given the app is rebuilt with {"upsert":{"concurrency":1,"waitMs":100}}
    And an "edit" token owned by a "user"
    And every apply spends 600 ms inside its transaction
    When I apply all of these upserts at once: [{"language":"en","type":"syllable","items":[{"text":"ba"}]},{"language":"es","type":"syllable","items":[{"text":"be"}]}]
    Then exactly one of those upserts applied and the other is a CONFLICT saying "Another library import is running; try again shortly"
    When I call the tool "library_get_summary" with {"language":"en"}
    Then the result "counts.syllable.total" equals 1

  @tool:library_upsert_assets
  Scenario: Applies queue for the gate and all finish when the wait is long enough
    Given the app is rebuilt with {"upsert":{"concurrency":1,"waitMs":5000}}
    And an "edit" token owned by a "user"
    And every apply spends 100 ms inside its transaction
    When I apply all of these upserts at once: [{"language":"en","type":"syllable","items":[{"text":"ba"}]},{"language":"en","type":"syllable","items":[{"text":"be"}]},{"language":"es","type":"syllable","items":[{"text":"bi"}]}]
    Then every one of those upserts applied or was refused with a CONFLICT
    And those upserts finished within 4000 ms
