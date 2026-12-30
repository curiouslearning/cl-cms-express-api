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

  Scenario: A manifest a group lists cannot be deleted; the refusal names the groups (Git Issue #65)
    Given "editor@curiouslearning.org" creates a "pilot" manifest "Pilot" for "sw" described ""
    And the groups "pilot-north, arm-b" list "m-1"
    When "m-1" is deleted based on version 2
    Then the conflict "MANIFEST_CHANGED" should be raised with the version 1
    When "m-1" is deleted
    Then the refusal should name the groups "pilot-north, arm-b"
    And the manifests of "sw" should be "m-sw, m-1"
    Given the groups "" list "m-1"
    When "m-1" is deleted
    Then the manifests of "sw" should be "m-sw"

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

  Scenario: Adding a game puts it at the end, on, pinned to the newest ready version of each part (Story 3, scenario 2)
    Given the pack "lang" of "crwp:the-dog" in "sw" v3 is not ready
    When "admin@curiouslearning.org" adds "crwp:the-dog" to "m-sw" at 11:00
    Then the answer should list the games "ftm, crwp:the-cat, crwp:the-dog" at version 2
    And the game "crwp:the-dog" should pin "engine-crwp-v4, core-crwp-the-dog-v1, lang-crwp-the-dog-sw-v2", on, by "admin@curiouslearning.org" at 11:00
    And the available games of the answer should be ""

  Scenario: A game without a language pack in the manifest's language, or without a ready part, cannot be added (Story 3, scenario 3)
    Then adding "letter-trace" to "m-sw" should raise the refusal "NO_LANGUAGE_PACK"
    Given the packs of "crwp:the-bird" in "sw" are a language pack only
    Then adding "crwp:the-bird" to "m-sw" should raise the refusal "NO_BOOK_PACK"
    Given the packs of "word-hunt" in "sw" are a language pack only
    Then adding "word-hunt" to "m-sw" should raise the refusal "NO_ENGINE_PACK"
    Given the packs of "crwp:the-owl" in "sw" are a book and a language pack that is not ready
    Then adding "crwp:the-owl" to "m-sw" should raise the refusal "PACK_NOT_READY"
    And the manifest "m-sw" should be named "Swahili" at version 1

  Scenario: A game already in the manifest cannot be added again; a manifest holds at most 500 games (Story 3, scenario 4)
    Then adding "ftm" to "m-sw" should raise the conflict "ENTRY_EXISTS"
    Given the manifest "m-sw" holds 500 games
    Then adding "crwp:the-dog" to "m-sw" should raise the conflict "MANIFEST_FULL"

  Scenario: Switching a game off and on, and retitling it, change the manifest's version and record who
    When "admin@curiouslearning.org" switches "ftm" in "m-sw" off at 11:00
    Then the answer should list the games "ftm, crwp:the-cat" at version 2
    And the game "ftm" of the answer should be off and not visible
    When "admin@curiouslearning.org" switches "ftm" in "m-sw" off at 11:05
    Then the answer should list the games "ftm, crwp:the-cat" at version 2
    When "editor@curiouslearning.org" retitles "crwp:the-cat" in "m-sw" "  The Cat (Paka)  " at 11:10
    Then the answer should list the games "ftm, crwp:the-cat" at version 3
    And the game "crwp:the-cat" of the answer should be titled "The Cat (Paka)", not the default
    When "editor@curiouslearning.org" retitles "crwp:the-cat" in "m-sw" "" at 11:15
    Then the game "crwp:the-cat" of the answer should be titled "The Cat", the default
    And changing "crwp:the-dog" in "m-sw" should raise a NotFoundError

  Scenario: Removing a game closes up the positions; it becomes available again
    When "admin@curiouslearning.org" removes "ftm" from "m-sw" at 11:00
    Then the answer should list the games "crwp:the-cat" at version 2
    And the game "crwp:the-cat" of the answer should be at position 1
    And the available games of the answer should be "ftm, crwp:the-dog"
    And removing "ftm" from "m-sw" should raise a NotFoundError

  Scenario: Saving an order lists the games in that order; off games keep their place (Story 4, scenarios 1 and 3)
    Given "admin@curiouslearning.org" adds "crwp:the-dog" to "m-sw" at 11:00
    And "admin@curiouslearning.org" switches "crwp:the-cat" in "m-sw" off at 11:01
    When "editor@curiouslearning.org" orders "m-sw" as "crwp:the-dog, ftm, crwp:the-cat" at 11:05
    Then the answer should list the games "crwp:the-dog, ftm, crwp:the-cat" at version 4
    And the game "crwp:the-cat" of the answer should be off and not visible
    When "editor@curiouslearning.org" orders "m-sw" as "crwp:the-dog, ftm, crwp:the-cat" at 11:06
    Then the answer should list the games "crwp:the-dog, ftm, crwp:the-cat" at version 4

  Scenario Outline: An order must name every game of the manifest exactly once (Story 4, scenario 2)
    Then ordering "m-sw" as "<order>" should raise a BadRequestError
    And the manifest "m-sw" should be named "Swahili" at version 1

    Examples:
      | order                        |
      | ftm                          |
      | ftm, ftm, crwp:the-cat       |
      | ftm, crwp:the-cat, crwp:x    |

  Scenario: A game change based on an old version is refused
    Given "admin@curiouslearning.org" switches "ftm" in "m-sw" off at 11:00
    Then removing "ftm" from "m-sw" based on version 1 should raise the conflict "MANIFEST_CHANGED"

  Scenario: Moving a pin to a newer version changes only that game of that manifest (Story 5, scenario 2)
    Given "editor@curiouslearning.org" creates a "study" manifest "Reading study" for "sw" described ""
    And "editor@curiouslearning.org" adds "ftm" to "m-1" at 10:50
    When "admin@curiouslearning.org" pins the "engine" of "ftm" in "m-sw" to "engine-ftm-v12" at 11:00
    Then the answer should list the games "ftm, crwp:the-cat" at version 2
    And the part "engine" of "ftm" in the answer should pin "engine-ftm-v12", not newer
    And the part "engine" of "ftm" in "m-1" should pin "engine-ftm-v12"
    When "admin@curiouslearning.org" pins the "engine" of "ftm" in "m-1" to "engine-ftm-v11" at 11:05
    Then the part "engine" of "ftm" in "m-sw" should pin "engine-ftm-v12"

  Scenario: A pin moves back to an older version (Story 5, scenario 3)
    When "admin@curiouslearning.org" pins the "lang" of "crwp:the-cat" in "m-sw" to "lang-crwp-the-cat-sw-v1" at 11:00
    Then the part "lang" of "crwp:the-cat" in the answer should pin "lang-crwp-the-cat-sw-v1", newer available
    And the answer should list the games "ftm, crwp:the-cat" at version 2

  Scenario Outline: A pin must name an existing, ready version of the same part (Story 5, scenarios 4 and 5)
    Given the packs of "ftm" in "en" are a language pack only
    Then pinning the "<kind>" of "<game>" in "m-sw" to "<item>" should raise the refusal "<code>"
    And the manifest "m-sw" should be named "Swahili" at version 1

    Examples:
      | kind   | game         | item                    | code            |
      | engine | ftm          | engine-crwp-v4          | PIN_WRONG_SLOT  |
      | core   | crwp:the-cat | core-crwp-the-dog-v1    | PIN_WRONG_SLOT  |
      | lang   | crwp:the-cat | lang-crwp-the-dog-sw-v1 | PIN_WRONG_SLOT  |
      | lang   | ftm          | lang-ftm-en-v1          | PIN_WRONG_SLOT  |
      | lang   | ftm          | engine-ftm-v12          | PIN_WRONG_SLOT  |
      | engine | ftm          | engine-ftm-v99          | UNKNOWN_VERSION |

  Scenario: A version that is not stored yet cannot be pinned (Story 5, scenario 5)
    Given the pack "engine" of "ftm" in "sw" v12 is not ready
    Then pinning the "engine" of "ftm" in "m-sw" to "engine-ftm-v12" should raise the refusal "PACK_NOT_READY"

  Scenario: A two-part game has no book to pin; an unknown game is not found (Story 5, scenario 6)
    Then pinning the "core" of "ftm" in "m-sw" to "core-crwp-the-cat-v1" should raise a BadRequestError
    And pinning the "engine" of "crwp:the-dog" in "m-sw" to "engine-crwp-v4" should raise a NotFoundError

  Scenario: A new language gets an empty language manifest named after it; asking again keeps it (Story 3, scenario 8)
    When the language manifest of "en" is made
    Then the language manifest of "en" should be "m-1", empty, named "EN" at version 1 by "system"
    When the language manifest of "en" is made
    Then the language manifest of "en" should be "m-1", empty, named "EN" at version 1 by "system"
    And the manifests of "en" should be "m-1"

  Scenario: Reading the language manifest of a language that has none makes its empty one, with no restart (T047)
    When the language manifest of "en" is read
    Then the answer should be the manifest "m-1" of purpose "language" for "en" named "EN" at version 1
    And the language manifest of "en" should be "m-1", empty, named "EN" at version 1 by "system"
    And the manifests of "en" should be "m-1"

  Scenario: With the checks, each game shows its asset check; a check that fails is shown, never thrown (Story 6, scenario 4)
    Given the asset check answers "blocking" for "ftm" and fails for "crwp:the-cat"
    When "m-sw" is read with the checks
    Then the game "ftm" of the answer should have the check "blocking" with no message
    And the game "crwp:the-cat" of the answer should have the check "check-failed" with the message "library unreachable"
    When "m-sw" is read
    Then no game of the answer should have a check

  Scenario: With the checks, the whole manifest is checked in one call, so its library is read once (#121 review)
    Given the asset check answers "complete" for "ftm" and fails for "crwp:the-cat"
    When "m-sw" is read with the checks
    Then the asset check should have been asked once, for "ftm, crwp:the-cat" in "sw"

  Scenario: A check that cannot run at all marks every game check-failed, never fails the read (#121 review)
    Given the asset check itself breaks with "connection lost"
    When "m-sw" is read with the checks
    Then the game "ftm" of the answer should have the check "check-failed" with the message "connection lost"
    And the game "crwp:the-cat" of the answer should have the check "check-failed" with the message "connection lost"

  Scenario: Checks limited to the first games check only those (MCP maxItems; #121 review)
    Given the asset check answers "complete" for "ftm" and fails for "crwp:the-cat"
    When "m-sw" is read with the checks of the first 1 game
    Then the asset check should have been asked once, for "ftm" in "sw"
    And the game "ftm" of the answer should have the check "complete" with no message
    And the game "crwp:the-cat" of the answer should have no check

  Scenario: A new manifest starts in Development; a new language's language manifest too (#122, Story 5)
    When "editor@curiouslearning.org" creates a "study" manifest "Reading study" for "sw" described ""
    Then the stored manifest "m-1" should be in the state "development"
    When the language manifest of "en" is made
    Then the stored manifest "m-2" should be in the state "development"
    And the stored manifest "m-sw" should be in the state "production"
