Feature: The library registry matches the asset tables (spec 019 invariant)
  Every live asset has exactly one live registry row whose id, language and type match, and every live registry row
  has its asset. The seed registers through the same path as every write, so the invariant holds right after it,
  and a second seed changes nothing.

  Scenario: After the seed, assets and live registry rows are the same set, and a second seed keeps it
    Given the test database is migrated and seeded
    Then every asset row should have exactly one live registry row, and the reverse
    When the seed runs again
    Then every asset row should have exactly one live registry row, and the reverse
    And the registry should still hold 52 rows

  Scenario: The seed registers the stored row, not the seed literal
    Given the test database is migrated and seeded
    And a seed grapheme was edited by hand and lost its registry row
    When the seed runs again
    Then the registry text of that grapheme is the stored text
    And the seed registered it exactly once

  Scenario: A seed whose registration fails inserts nothing
    Given the test database is migrated and seeded
    When a seed with a new grapheme runs against a registry that fails
    Then the seed should have failed
    And the new grapheme should not exist
