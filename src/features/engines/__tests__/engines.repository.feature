Feature: Engines repository contract
  Every EnginesRepository implementation (the mock and Postgres) behaves the same, starting from the fixtures.

  Background:
    Given an engines repository seeded with the fixtures

  Scenario: Engines are listed by slug and found by slug
    Then the engines should be "crwp, ftm"
    And the engine "ftm" should have the title "Feed The Monster"
    And the engine "nope" should not exist

  Scenario: Upserting an engine adds it, or replaces it in place
    When I upsert the engine "abc" titled "Alphabet" created at "2026-10-13T01:02:03.456Z"
    And I upsert the engine "crwp" titled "Curious Reader 2" created at "2026-03-02T10:00:00.000Z"
    Then the engines should be "abc, crwp, ftm"
    And the engine "crwp" should have the title "Curious Reader 2"
    And the engine "abc" should have been created at "2026-10-13T01:02:03.456Z"
    And the upsert should have returned the engine "crwp" titled "Curious Reader 2"

  Scenario: Changing an engine's orientation
    When I set the orientation of "ftm" to "auto"
    Then the result should be the engine "ftm" with orientation "auto"
    And the engine "ftm" should have the orientation "auto"
    When I set the orientation of "nope" to "auto"
    Then there should be no result

  Scenario: Engines are cacheable by default; the setting changes on its own or with the orientation (spec 029)
    Then the engine "ftm" should be cacheable "true"
    And the engine "crwp" should be cacheable "true"
    When I set cacheable of "ftm" to "false"
    Then the engine "ftm" should be cacheable "false"
    And the engine "ftm" should have the orientation "landscape"
    When I change "crwp" to the orientation "auto" and cacheable "false"
    Then the engine "crwp" should be cacheable "false"
    And the engine "crwp" should have the orientation "auto"
    When I apply an empty patch to "ftm"
    Then the result should be the engine "ftm" with orientation "landscape"
    When I set cacheable of "nope" to "false"
    Then there should be no result

  Scenario: Cores are listed by slug, for every engine or one
    Then the cores should be "crwp/my-family, crwp/the-cat"
    And the cores of "crwp" should be "crwp/my-family, crwp/the-cat"
    And the cores of "ftm" should be ""

  Scenario: Cores with the same slug keep their order, and a replaced core moves to the end
    When I upsert the core "ftm/the-cat" titled "Another cat"
    Then the cores should be "crwp/my-family, crwp/the-cat, ftm/the-cat"
    When I upsert the core "crwp/the-cat" titled "The Cat, revised"
    Then the cores should be "crwp/my-family, ftm/the-cat, crwp/the-cat"
    And the core "crwp/the-cat" should have the title "The Cat, revised"

  Scenario: Engine slugs are reserved once
    Then the engine slug reservations should be "crwp, ftm, letter-trace"
    When I reserve the engine slug "word-hunt" for "editor@curiouslearning.org"
    Then the reservation should succeed
    When I reserve the engine slug "ftm" for "editor@curiouslearning.org"
    Then the reservation should be refused
    And the engine slug reservations should be "crwp, ftm, letter-trace, word-hunt"
    And the engine slug "ftm" should still be reserved by "admin@curiouslearning.org"

  Scenario: Two simultaneous reservations of one engine slug: exactly one wins
    When two requests reserve the engine slug "race" at the same time
    Then exactly one reservation should succeed
    And the engine slug reservations should be "crwp, ftm, letter-trace, race"

  Scenario: Core slugs are reserved once per engine
    Then the core slug reservations should be "crwp/my-family, crwp/the-cat"
    When I reserve the core slug "crwp/the-cat"
    Then the reservation should be refused
    When I reserve the core slug "ftm/the-cat"
    Then the reservation should succeed
    And the core slug reservations should be "crwp/my-family, crwp/the-cat, ftm/the-cat"
    And the core slug reservations of "ftm" should be "ftm/the-cat"

  Scenario: Two simultaneous reservations of one core slug: exactly one wins
    When two requests reserve the core slug "crwp/race" at the same time
    Then exactly one reservation should succeed
