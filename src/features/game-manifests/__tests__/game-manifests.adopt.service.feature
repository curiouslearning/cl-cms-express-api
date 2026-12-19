Feature: Today's app lists become the language manifests at the first start (#121, Story 1)
  ensureLanguageManifests runs before the server serves. Each language without a language manifest gets one made from
  its current app list (the automatic list of spec 029 with its overrides): the apps that are not removed, in the
  list's order, with their titles and on/off, each part pinned to the version today's rule would send (the newest).
  The clock reads 2026-12-17 08:00 UTC.

  Background:
    Given the languages "sw" (Swahili) and "en" (English)
    And the packs:
      | kind   | engine | book    | lang | version | ready |
      | engine | ftm    |         |      | 10      | yes   |
      | engine | ftm    |         |      | 11      | yes   |
      | lang   | ftm    |         | sw   | 3       | yes   |
      | engine | crwp   |         |      | 4       | yes   |
      | core   | crwp   | the-cat |      | 1       | yes   |
      | core   | crwp   | the-cat |      | 2       | yes   |
      | lang   | crwp   | the-cat | sw   | 6       | yes   |
      | lang   | crwp   | the-cat | sw   | 7       | yes   |
      | core   | crwp   | the-dog |      | 1       | yes   |
      | lang   | crwp   | the-dog | sw   | 2       | yes   |
      | lang   | ftm    |         | en   | 1       | yes   |
    And the overrides:
      | lang | appKey       | state   | title          | order |
      | sw   | crwp:the-cat | on      | The Cat (Paka) | 1     |
      | sw   | crwp:the-dog | off     |                |       |

  Scenario: Each language's manifest lists its apps in today's order, titles and on/off (Story 1, scenario 1)
    Given the language pack of "letter-trace" in "sw" v1, removed from the Apps tab
    When the language manifests are ensured
    Then the language manifest of "sw" should list "crwp:the-cat, ftm, crwp:the-dog"
    And its game "crwp:the-cat" should be on, titled "The Cat (Paka)"
    And its game "ftm" should be on, with the default title
    And its game "crwp:the-dog" should be off, with the default title
    And the language manifest of "sw" should be named "Swahili" at version 1, made by "system" at 08:00
    And the language manifest of "en" should list "ftm"

  Scenario: The change-over makes its language manifests in Production, so what ships keeps shipping (#122, Story 1)
    When the language manifests are ensured
    Then the language manifest of "sw" should be in the state "production"
    And the language manifest of "en" should be in the state "production"

  Scenario: After the change-over, a language whose create made no manifest gets it in Development, as a read would (#122, Story 5)
    Given the language manifests are ensured
    And the language "ha" (Hausa) has no pack
    When the language manifests are ensured
    Then the language manifest of "ha" should be in the state "development"
    And the language manifest of "sw" should be in the state "production"

  Scenario: Each part is pinned to the version today's rule would send next (Story 1, scenario 2)
    When the language manifests are ensured
    Then the game "ftm" of "sw" should pin "engine-ftm-v11, lang-ftm-sw-v3"
    And the game "crwp:the-cat" of "sw" should pin "engine-crwp-v4, core-crwp-the-cat-v2, lang-crwp-the-cat-sw-v7"

  Scenario: A language with no language pack gets an empty language manifest (Story 1, scenario 4)
    Given the language "ha" (Hausa) has no pack
    When the language manifests are ensured
    Then the language manifest of "ha" should list ""

  Scenario: A second start makes nothing and keeps an editor's change (Story 1, scenario 5)
    Given the language manifests are ensured
    And an editor removed "ftm" from the language manifest of "sw"
    When the language manifests are ensured
    Then the language manifest of "sw" should list "crwp:the-cat, crwp:the-dog"
    And 2 "game manifest made" lines should have been logged in all
    And each start should have read the language manifests in one query, not one per language (#121 review)

  Scenario: A language manifest another instance made meanwhile is kept, and this start goes on (#121 review)
    Given another instance makes the language manifest of "sw" just before this start stores it
    When the language manifests are ensured
    Then the language manifest of "sw" should be "other-sw"
    And the language manifest of "sw" should list ""
    And the language manifest of "en" should list "ftm"
    And "game manifest made" should have been logged only for "en"

  Scenario: Two starts at once make exactly one language manifest per language, without an error (#121 review)
    When two starts ensure the language manifests at once
    Then the language manifests should be one for each of "en, sw"
    And the language manifest of "sw" should list "crwp:the-cat, ftm, crwp:the-dog"
    And "game manifest made" should have been logged only for "en, sw"

  Scenario: An app whose newest language pack is not ready is pinned to it and keeps its problem (Story 1, scenario 6)
    Given the language pack of "ftm" in "sw" v4, not ready
    When the language manifests are ensured
    Then the game "ftm" of "sw" should pin "engine-ftm-v11, lang-ftm-sw-v4"
    And the game "ftm" of "sw" should have the problem "pack-not-ready" and not be visible

  Scenario: A missing part is pinned to nothing and keeps its problem
    Given the book "the-bird" of "crwp" has a language pack in "sw" and no book pack
    When the language manifests are ensured
    Then the game "crwp:the-bird" of "sw" should pin "engine-crwp-v4, -, lang-crwp-the-bird-sw-v1"
    And the game "crwp:the-bird" of "sw" should have the problem "missing-book-pack" and not be visible

  Scenario: Each manifest made is logged with its games; a failure stops the start-up
    When the language manifests are ensured
    Then the log should say "game manifest made" for "en" with 1 game and for "sw" with 3 games
    Given storing the manifest of "ha" fails
    And the language "ha" (Hausa) has no pack
    Then ensuring the language manifests should fail

  # T042: pull request 1 made the manifests once and kept nothing in step. Pull request 2's first start rebuilds every
  # language manifest nobody has edited (version 1, made by "system") from the app list of that moment, then records
  # the step, so it never runs again.
  Scenario: The app list changed after pull request 1 made the manifests: the untouched ones are rebuilt (T042)
    Given the language manifests were made at a first start of pull request 1
    And the language pack of "letter-trace" in "sw" v1, added later
    And "ftm" was removed from the Apps tab of "sw"
    And the pack "engine" of "crwp" v5 was uploaded later
    When the language manifests are ensured
    Then the language manifest of "sw" should list "crwp:the-cat, letter-trace, crwp:the-dog"
    And the game "crwp:the-cat" of "sw" should pin "engine-crwp-v5, core-crwp-the-cat-v2, lang-crwp-the-cat-sw-v7"
    And the language manifest of "sw" should be named "Swahili" at version 1, made by "system" at 08:00
    And "game manifest rebuilt" should have been logged only for "en, sw"

  Scenario: A language manifest an editor changed is not rebuilt (T042)
    Given the language manifests were made at a first start of pull request 1
    And an editor removed "ftm" from the language manifest of "sw"
    And the pack "engine" of "crwp" v5 was uploaded later
    When the language manifests are ensured
    Then the language manifest of "sw" should list "crwp:the-cat, crwp:the-dog"
    And the game "crwp:the-cat" of "sw" should pin "engine-crwp-v4, core-crwp-the-cat-v2, lang-crwp-the-cat-sw-v7"
    And "game manifest rebuilt" should have been logged only for "en"

  Scenario: The rebuild runs once: a later start rebuilds nothing (T042)
    Given the language manifests were made at a first start of pull request 1
    And the language manifests are ensured
    And the pack "engine" of "crwp" v5 was uploaded later
    And the language pack of "letter-trace" in "sw" v1, added later
    When the language manifests are ensured
    Then the language manifest of "sw" should list "crwp:the-cat, ftm, crwp:the-dog"
    And the game "crwp:the-cat" of "sw" should pin "engine-crwp-v4, core-crwp-the-cat-v2, lang-crwp-the-cat-sw-v7"
    And "game manifest rebuilt" should have been logged only for "en, sw"

  Scenario: A database whose manifests this version made never rebuilds them, a new language's empty one included (T042)
    Given the language manifests are ensured
    And the language "ha" (Hausa) has no pack
    And the language manifests are ensured
    And the language pack of "ftm" in "ha" v1, added later
    And the pack "engine" of "crwp" v5 was uploaded later
    When the language manifests are ensured
    Then the language manifest of "ha" should list ""
    And the game "crwp:the-cat" of "sw" should pin "engine-crwp-v4, core-crwp-the-cat-v2, lang-crwp-the-cat-sw-v7"
    And "game manifest rebuilt" should have been logged only for ""

  # T018 (SC-001): the change-over is byte-safe. The v2 files Publish generates from the freshly made language manifests
  # equal, byte for byte, those it generated from the app lists before; the preview compares exactly these files with
  # the live revision, so it is unchanged too.
  Scenario: Publish from the freshly made manifests writes the same bytes as from the app lists (T018)
    Given the language pack of "letter-trace" in "sw" v1, removed from the Apps tab
    And the language pack of "ftm" in "sw" v4, not ready
    When the language manifests are ensured
    Then the v2 files from the language manifests should equal those from the app lists, byte for byte, and list 2 apps

  Scenario: The same holds for 300 generated sets of packs, overrides and languages (T018)
    Then for 300 generated sets of packs and overrides, the v2 files from the freshly made manifests should equal those from the app lists, byte for byte
