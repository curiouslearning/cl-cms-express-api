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
    And no schema should have been fetched

  Scenario: Creating an app without a schema fetches nothing: the app has no schema yet
    Given "https://garden.example.org/content-schema.json" serves a schema at version "4.0.0"
    When "admin@curiouslearning.org" creates the app "Word Garden" without a schema
    Then the app should have no schema version and the status "needs-import"
    And the app should have the schema version "" and no schema fetch time
    And no schema should have been fetched

  Scenario: A fetcher failure that is not a fetch problem is not turned into a 422
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    And the fetcher breaks with "boom"
    When an admin tries to reload the schema of the app "Fetched"
    Then the error "boom" should be passed on

  Scenario: Reloading uses the clock
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    And "https://games.example.org/content-schema.json" serves a schema at version "1.5.0"
    When the clock reads "2026-11-03T00:00:00.000Z"
    And an admin reloads the schema of the app "Fetched"
    Then the app should have the schema version "1.5.0"
    And the app should have the schema fetch time "2026-11-03T00:00:00.000Z"
    And the app should have been updated at "2026-11-03T00:00:00.000Z"

  Scenario: Uploading a schema clears the fetch time of a fetched one
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    When the clock reads "2026-11-02T00:00:00.000Z"
    And an admin gives the app "Fetched" a schema at version "1.1.0"
    Then the app should have the schema version "1.1.0" and no schema fetch time
    And the app should have been updated at "2026-11-02T00:00:00.000Z"

  Scenario: Saving a first version imported from the app's URL sets the fetch time to the save's time (Git Issue #73)
    Given "https://garden.example.org/content-schema.json" serves a schema at version "4.0.0"
    And "admin@curiouslearning.org" creates the app "Word Garden" without a schema
    When the clock reads "2026-11-03T00:00:00.000Z"
    And an admin imports the app's schema from its URL and saves it as its first version
    Then the app should have the schema version "4.0.0"
    And the app should have the schema fetch time "2026-11-03T00:00:00.000Z"

  Scenario: A token's save of an app's first version is refused, as a first version is active at once (Git Issue #83)
    Given "https://garden.example.org/content-schema.json" serves a schema at version "4.0.0"
    And "admin@curiouslearning.org" creates the app "Word Garden" without a schema
    When a token tries to import the app's schema from its URL and save it as its first version
    Then the save should be refused with 403 "first schema version is active at once"
    And the app should have no schema version and the status "needs-import"

  Scenario: Activating a version sets the fetch time from it: a fetched one gives its save time, an uploaded one none (Git Issue #73)
    Given "admin@curiouslearning.org" creates the app "Word Garden" with a schema at version "1.0.0"
    And "https://garden.example.org/content-schema.json" serves a schema at version "1.5.0"
    When the clock reads "2026-11-03T00:00:00.000Z"
    And an admin reloads the schema of the app "Word Garden"
    Then the app should have the schema version "1.0.0" and no schema fetch time
    When the clock reads "2026-11-04T00:00:00.000Z"
    And an admin activates revision 2 of the app "Word Garden"
    Then the app should have the schema version "1.5.0"
    And the app should have the schema fetch time "2026-11-03T00:00:00.000Z"
    And the app should have been updated at "2026-11-04T00:00:00.000Z"
    When an admin activates revision 1 of the app "Word Garden"
    Then the app should have the schema version "1.0.0" and no schema fetch time

  Scenario: Activating an older fetched version gives its own fetch time (Git Issue #73)
    Given "https://garden.example.org/content-schema.json" serves a schema at version "1.0.0"
    And "admin@curiouslearning.org" creates the app "Word Garden" without a schema
    When the clock reads "2026-11-03T00:00:00.000Z"
    And an admin reloads the schema of the app "Word Garden"
    And "https://garden.example.org/content-schema.json" serves a schema at version "1.1.0"
    And the clock reads "2026-11-05T00:00:00.000Z"
    And an admin reloads the schema of the app "Word Garden"
    And an admin activates revision 2 of the app "Word Garden"
    Then the app should have the schema fetch time "2026-11-05T00:00:00.000Z"
    When an admin activates revision 1 of the app "Word Garden"
    Then the app should have the schema version "1.0.0"
    And the app should have the schema fetch time "2026-11-03T00:00:00.000Z"

  Scenario: Renaming keeps the schema and its fetch time
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    When an admin renames the app "Fetched" to "Renamed"
    Then the app should have the schema fetch time "2026-10-30T00:00:00.000Z"

  Scenario: An empty change touches nothing
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    When an admin changes nothing on the app "Fetched"
    Then the app should have been updated at "2026-10-30T00:00:00.000Z"

  Scenario: A content is checked against the language port before it is validated or stored
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    And the languages port knows only "en"
    When an editor tries to add the content "Bonjour" in "fr" to the app "Fetched"
    Then a ValidationError should be raised
    And the app "Fetched" should have no contents

  Scenario: A language deleted between the check and the write is reported as unknown
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    And the repository has lost the language "en"
    When an editor tries to add the content "Hello" in "en" to the app "Fetched"
    Then a ValidationError should be raised

  Scenario: Editing a content uses the clock and the editor, and stamps the app's version
    Given the app "Fetched" whose schema was fetched at "2026-10-30T00:00:00.000Z"
    And "editor@curiouslearning.org" added the content "Hello" in "en" to the app "Fetched"
    When the clock reads "2026-11-05T00:00:00.000Z"
    And "admin@curiouslearning.org" renames the content to "Hi"
    Then the content should be "Hi", updated at "2026-11-05T00:00:00.000Z" by "admin@curiouslearning.org" and stamped "1.0.0"

  Scenario: An engine's schema whose active version disappears while it is read is no schema, not a 404 (spec 040, T007)
    Given an admin registers the app "Garden" for the engine "ftm" with a schema at version "1.0.0"
    And the app's active schema version can no longer be found
    When the gameplay data schema of the engine "ftm" is read
    Then it should name the app "Garden" and have no schema
