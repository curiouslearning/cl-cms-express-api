Feature: Changing one language's apps changes its language manifest (spec 035, CLT-213; #121 T022; #124)
  The service over the spec 029 builder and the language manifests, wired as in src/app.ts: the list is the language
  manifest, and every change is a change of it (one version each, who recorded) and of nothing else (#124: the old
  override rows are no longer written). On the mock content English has the apps "crwp:the-cat" and "ftm", Spanish has
  "ftm"; the language manifests are made from those lists at the start, by "system", as the change-over makes them.

  Background:
    Given the mock content and its language manifests

  Scenario: An unknown language is not found, whatever the change
    Then listing the apps of "zz" should raise a NotFoundError
    And setting "ftm" in "zz" to "off" should raise a NotFoundError
    And titling "ftm" in "zz" "X" should raise a NotFoundError
    And ordering "zz" as "ftm" should raise a NotFoundError
    And resetting "ftm" in "zz" should raise a NotFoundError

  Scenario: Switching off, retitling and ordering change the language manifest's games, one version each (#121 Story 8, scenario 2)
    When "editor@curiouslearning.org" sets "ftm" in "en" to "off"
    And "editor@curiouslearning.org" titles "crwp:the-cat" in "en" "  Cat  "
    And "editor@curiouslearning.org" orders "en" as "crwp:the-cat, ftm"
    Then the language manifest of "en" should list "crwp:the-cat (Cat), ftm (off)" at version 4, by "editor@curiouslearning.org"
    And the answer should list the apps of "en" as "crwp:the-cat, ftm"
    And the answer should list "ftm" in "en" as "off"
    And the answer should list "crwp:the-cat" in "en" titled "Cat"

  Scenario: A blank or null title brings the default title back
    Given "editor@curiouslearning.org" titles "ftm" in "en" "Feed"
    When "editor@curiouslearning.org" titles "ftm" in "en" "   "
    Then the answer should list "ftm" in "en" with its default title
    Given "editor@curiouslearning.org" titles "ftm" in "en" "Feed"
    When "editor@curiouslearning.org" clears the title of "ftm" in "en"
    Then the language manifest of "en" should list "ftm, crwp:the-cat" at version 5, by "editor@curiouslearning.org"

  Scenario: No change writes an old override row (#124)
    Given the old override "en/ftm" is state "off", title "Old", order 9
    When "editor@curiouslearning.org" sets "crwp:the-cat" in "en" to "off"
    And "editor@curiouslearning.org" titles "ftm" in "en" "Feed"
    And "editor@curiouslearning.org" orders "en" as "crwp:the-cat, ftm"
    And "editor@curiouslearning.org" sets "ftm" in "en" to "removed"
    And "ftm" in "en" is reset
    Then the override rows should be exactly the old override "en/ftm"

  Scenario: An app that is not in the list is not found, an old override row or not (#124)
    Given the old override "es/crwp:old-book" is state "removed", title "Old", order 1
    Then setting "letter-trace" in "en" to "off" should raise a NotFoundError
    And titling "letter-trace" in "en" "X" should raise a NotFoundError
    And resetting "letter-trace" in "en" should raise a NotFoundError
    And setting "crwp:old-book" in "es" to "on" should raise a NotFoundError
    And the language manifest of "es" should list "ftm" at version 1, by "system"

  Scenario Outline: An order that is not exactly the non-removed apps is refused and nothing changes
    Given "editor@curiouslearning.org" sets "crwp:the-cat" in "en" to "off"
    When "editor@curiouslearning.org" orders "en" as "<order>"
    Then a ValidationError should have been raised naming "<problem>"
    And the language manifest of "en" should still list "ftm, crwp:the-cat (off)" at version 2, by "editor@curiouslearning.org"

    Examples:
      | order                    | problem                                |
      | ftm                      | "crwp:the-cat" is missing              |
      | ftm, crwp:the-cat, zz    | "zz" is not one of the language's apps |
      | ftm, crwp:the-cat, ftm   | "ftm" is named more than once          |

  Scenario: Removed, an app leaves the manifest; switched on again it is added at the end with its default title (#121 Story 8, scenarios 3 and 4; #124)
    Given "editor@curiouslearning.org" titles "ftm" in "en" "Feed"
    When "editor@curiouslearning.org" sets "ftm" in "en" to "removed"
    Then the language manifest of "en" should list "crwp:the-cat" at version 3, by "editor@curiouslearning.org"
    And the answer should list "ftm" in "en" as "removed"
    And titling "ftm" in "en" "X" should raise a NotFoundError
    And ordering "en" as "ftm, crwp:the-cat" should raise a ValidationError
    When "editor@curiouslearning.org" sets "ftm" in "en" to "off"
    Then the language manifest of "en" should list "crwp:the-cat, ftm (off)" at version 4, by "editor@curiouslearning.org"
    And the game "ftm" of the language manifest of "en" should pin the newest version of each part

  Scenario: Reset switches the game on and drops its title, keeping its place; a game not in the manifest is added at the end
    Given "editor@curiouslearning.org" sets "ftm" in "en" to "off"
    And "editor@curiouslearning.org" titles "ftm" in "en" "Feed"
    When "ftm" in "en" is reset by "admin@curiouslearning.org"
    Then the language manifest of "en" should list "ftm, crwp:the-cat" at version 4, by "admin@curiouslearning.org"
    Given "editor@curiouslearning.org" sets "ftm" in "en" to "removed"
    When "ftm" in "en" is reset by "admin@curiouslearning.org"
    Then the language manifest of "en" should list "crwp:the-cat, ftm" at version 6, by "admin@curiouslearning.org"

  Scenario: A language that has lost its language manifest gets it back with the first change (#121 T047)
    Given the language manifest of "sw" is gone
    When "editor@curiouslearning.org" sets "crwp:my-family" in "sw" to "off"
    Then the language manifest of "sw" should list "crwp:my-family (off)" at version 2, by "editor@curiouslearning.org"
