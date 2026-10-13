Feature: Apps service rules
  Business rules of the apps service, with an in-memory repository, a fixed clock and a fixed id generator.

  Background:
    Given the clock reads "2026-11-01T10:00:00.000Z"
    And the next id is "60000000-0000-4000-8000-000000000001"

  Scenario: Creating an app uses the clock and the id generator, and records an uploaded schema
    When "admin@curiouslearning.org" creates the app "Word Garden" with a schema at version "3.0.0"
    Then the app should have the id "60000000-0000-4000-8000-000000000001"
    And the app should have been created and updated at "2026-11-01T10:00:00.000Z" by "admin@curiouslearning.org"
    And the app should have the schema version "3.0.0" and no schema fetch time

  Scenario: Uploading a schema clears the fetch time of a fetched one
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    When the clock reads "2026-11-02T00:00:00.000Z"
    And an admin gives the app "Fetched" a schema at version "1.1.0"
    Then the app should have the schema version "1.1.0" and no schema fetch time
    And the app should have been updated at "2026-11-02T00:00:00.000Z"

  Scenario: Renaming keeps the schema and its fetch time
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    When an admin renames the app "Fetched" to "Renamed"
    Then the app should have the schema fetch time "2026-10-30T00:00:00.000Z"

  Scenario: An empty change touches nothing
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    When an admin changes nothing on the app "Fetched"
    Then the app should have been updated at "2026-10-30T00:00:00.000Z"
