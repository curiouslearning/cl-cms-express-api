Feature: An app change with a schema saves both or neither (Git Issue #71)
  The deprecated PATCH /api/apps/{id} with `schema`, through the service over the mock repository. The service checks
  the name and the engine link before it writes; in the first two scenarios another admin changes them in between.

  Background:
    Given the app "Garden" with a schema at version "1.0.0"
    And the app "Orchard"

  Scenario: A name taken at the moment of writing stores no new version (Git Issue #71)
    Given another admin renames "Orchard" to "Meadow" just after the name is checked
    When an admin renames "Garden" to "Meadow" with a schema at version "2.0.0"
    Then it should fail as a conflict
    And "Garden" should still have 1 schema version

  Scenario: An engine linked at the moment of writing stores no new version (Git Issue #71)
    Given another admin links "Orchard" to the engine "ftm" just after the link is checked
    When an admin links "Garden" to the engine "ftm" with a schema at version "2.0.0"
    Then it should fail with the code "ENGINE_ALREADY_LINKED"
    And "Garden" should still have 1 schema version

  Scenario: A rename with a new schema version stores both (Git Issue #71)
    When an admin renames "Garden" to "Meadow" with a schema at version "2.0.0"
    Then the app "Meadow" should have 2 schema versions

  Scenario: A schema equal to the latest saves no version, and the rename goes through (Git Issue #71)
    When an admin renames "Garden" to "Meadow" with a schema at version "1.0.0"
    Then the app "Meadow" should have 1 schema version
