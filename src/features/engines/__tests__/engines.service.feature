Feature: Engines service
  Rules for immutable engine and core slugs, independent of HTTP

  Scenario: A reservation records who reserved the slug and when
    Given the clock reads "2026-10-01T09:00:00.000Z"
    When "editor@example.org" reserves the engine slug "word-builder"
    Then the reservation should be created by "editor@example.org" at "2026-10-01T09:00:00.000Z"
    And the reservation should not be initialized

  Scenario: Core slugs need an uploaded engine
    When "editor@example.org" tries to reserve the core slug "a-book" under "letter-trace"
    Then a "BadRequestError" should be raised

  Scenario: Core slugs are unique per engine
    When "editor@example.org" tries to reserve the core slug "the-cat" under "crwp"
    Then a "ConflictError" should be raised

  Scenario: Changing an engine's cacheable setting schedules one rebuild (spec 029)
    When an editor sets cacheable of "ftm" to "false"
    Then the engine should be returned with cacheable "false" and orientation "landscape"
    And one rebuild should be scheduled for "engine settings changed"

  Scenario: An unknown engine's gameplay data schema is not found, and the apps feature is not asked (spec 040)
    When the gameplay data schema of the engine "nope" is read
    Then a "NotFoundError" should be raised
    And the apps feature should not have been asked for a schema
