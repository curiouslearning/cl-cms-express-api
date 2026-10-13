Feature: Row helpers for Postgres repositories

  Scenario: A write that returned its row yields it
    Then taking the single "engine" row of a list with one row should give that row

  Scenario: A write that returned nothing is an error naming the row
    Then taking the single "engine" row of an empty list should fail with "Expected one engine row, got none"

  Scenario: Seeding an empty list sends no statement
    When I insert the missing rows of an empty list
    Then no statement should have been sent
