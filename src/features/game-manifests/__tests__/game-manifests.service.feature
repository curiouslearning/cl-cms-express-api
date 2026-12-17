Feature: Changing manifests (#121)
  The manifests service over the mock repository, fixed packs and a fixed clock (2026-12-16 10:42 UTC). Swahili and
  English are active, Latin is retired. Swahili has a ready language pack for Feed The Monster and for The Cat and The
  Dog (book games of Curious Reader); new manifests get the ids m-1, m-2, ….

  Background:
    Given the languages "sw" active, "en" active and "la" retired
    And the ready packs of the example
    And the language manifest "m-sw" of "sw" holds "ftm, crwp:the-cat"

  Scenario: An editor creates a study manifest; it is saved empty at version 1 (Story 3, scenario 1)
    When "editor@curiouslearning.org" creates a "study" manifest "Reading study" for "sw" described "Pilot in Kenya"
    Then the answer should be the manifest "m-1" of purpose "study" for "sw" named "Reading study" at version 1
    And the answer should have no games and the available games "ftm, crwp:the-cat, crwp:the-dog"
    And the answer should be created and updated by "editor@curiouslearning.org" at 10:42
    And the manifests of "sw" should be "m-sw, m-1"

  Scenario: A manifest's name is trimmed and checked; its language must exist and not be retired
    When "editor@curiouslearning.org" creates a "pilot" manifest "  Pilot  " for "sw" described ""
    Then the answer should be the manifest "m-1" of purpose "pilot" for "sw" named "Pilot" at version 1
    And creating a "study" manifest for "zz" should raise a NotFoundError
    And creating a "study" manifest for "la" should raise the conflict "LANGUAGE_RETIRED"
    And creating a "language" manifest for "en" should raise the refusal "LANGUAGE_PURPOSE"

  Scenario: Renaming raises the version and records who; a change that changes nothing does not
    When "admin@curiouslearning.org" renames "m-sw" to "Kiswahili" at 11:00
    Then the answer should be the manifest "m-sw" of purpose "language" for "sw" named "Kiswahili" at version 2
    And the answer should be updated by "admin@curiouslearning.org" at 11:00
    When "editor@curiouslearning.org" renames "m-sw" to "Kiswahili" at 11:05
    Then the answer should be the manifest "m-sw" of purpose "language" for "sw" named "Kiswahili" at version 2
    And the answer should be updated by "admin@curiouslearning.org" at 11:00
    When "editor@curiouslearning.org" describes "m-sw" as "The app's list" at 11:10
    Then the answer should be the manifest "m-sw" of purpose "language" for "sw" named "Kiswahili" at version 3
    And the answer should be described "The app's list"

  Scenario: A change based on an old version is refused, naming the current version (Story 3, scenario 5)
    Given "admin@curiouslearning.org" renames "m-sw" to "Kiswahili" at 11:00
    When "editor@curiouslearning.org" renames "m-sw" to "Swahili (Kenya)" based on version 1
    Then the conflict "MANIFEST_CHANGED" should be raised with the version 2
    And the manifest "m-sw" should be named "Kiswahili" at version 2
    When "editor@curiouslearning.org" renames "m-sw" to "Swahili (Kenya)" based on version 2
    Then the answer should be the manifest "m-sw" of purpose "language" for "sw" named "Swahili (Kenya)" at version 3

  Scenario: The language manifest cannot be deleted; another manifest can (Story 3, scenario 7)
    Given "editor@curiouslearning.org" creates a "study" manifest "Reading study" for "sw" described ""
    When "m-sw" is deleted
    Then the conflict "LANGUAGE_MANIFEST" should be raised
    And the manifests of "sw" should be "m-sw, m-1"
    When "m-1" is deleted based on version 2
    Then the conflict "MANIFEST_CHANGED" should be raised with the version 1
    When "m-1" is deleted based on version 1
    Then the manifests of "sw" should be "m-sw"
    And deleting "m-1" should raise a NotFoundError

  Scenario: Manifests are listed and read, by id or as the language manifest of a code
    Given "editor@curiouslearning.org" creates a "pilot" manifest "Pilot" for "en" described ""
    Then the list should be "m-1, m-sw"
    And the list of the purpose "language" should be "m-sw"
    And the list of the language "sw" should be "m-sw"
    And the summary "m-sw" in the list should count 2 games, 2 visible and 0 with problems
    And reading the language manifest of "sw" should give "m-sw" with the games "ftm, crwp:the-cat"
    And reading "m-sw" should give "m-sw" with the games "ftm, crwp:the-cat"
    And reading "nope" should raise a NotFoundError
    And reading the language manifest of "zz" should raise a NotFoundError
    And reading the language manifest of "en" should raise a NotFoundError
