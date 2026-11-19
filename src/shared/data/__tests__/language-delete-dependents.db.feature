Feature: A language's app overrides go only when its delete commits (spec 029 T003, Postgres only)
  The overrides are deleted inside the language delete's transaction (deleteDependents). If a later step of the delete
  fails, the transaction rolls back: the language and its overrides are both still there.

  Scenario: A delete whose dependents step fails after removing the overrides keeps the language and its overrides
    Given a fresh database where "haitian-creole" has 1 app override
    And a languages repository whose delete removes the overrides and then fails
    When the language "haitian-creole" is deleted
    Then the delete should have failed
    And the language "haitian-creole" should still exist
    And "haitian-creole" should still have 1 app override
