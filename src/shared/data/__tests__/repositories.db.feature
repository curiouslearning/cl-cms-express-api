Feature: Postgres repositories keep data across restarts (spec 008)

  Scenario: What one server instance writes, the next one reads
    Given repositories built for "postgres" on the seeded test database
    When a language "pt" is added and the language "es" is renamed "Castellano" through them
    And the engine slug "word-hunt" is reserved through them
    And the repositories are built again, as after a restart
    Then the language codes should be "en, es, fr, haitian-creole, pt, sw"
    And the language "es" should be named "Castellano"
    And the engine slug reservations should include "word-hunt"
