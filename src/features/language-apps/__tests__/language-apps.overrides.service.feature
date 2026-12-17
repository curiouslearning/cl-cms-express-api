Feature: Changing one language's apps (spec 035, CLT-213)
  The service over the spec 029 builder and the overrides repository, on the mock content (English has the apps
  "crwp:the-cat" and "ftm", Spanish has "ftm"). A row exists only while it differs from the default: state on, no
  title, no saved order. The clock reads 2026-11-25 12:00 UTC.

  Background:
    Given the mock content and no override

  Scenario: An unknown language is not found, whatever the change
    Then listing the apps of "zz" should raise a NotFoundError
    And setting "ftm" in "zz" to "off" should raise a NotFoundError
    And titling "ftm" in "zz" "X" should raise a NotFoundError
    And ordering "zz" as "ftm" should raise a NotFoundError
    And resetting "ftm" in "zz" should raise a NotFoundError

  Scenario: Hiding an app stores a row with who and when
    When "editor@curiouslearning.org" sets "ftm" in "en" to "off"
    Then the answer should list "ftm" in "en" as "off"
    And the override "en/ftm" should be state "off", no title, no order, by "editor@curiouslearning.org" at 12:00

  Scenario: Setting an app back to on with nothing else deletes its row
    Given the override "en/ftm" is state "off", no title, no order
    When "editor@curiouslearning.org" sets "ftm" in "en" to "on"
    Then there should be no override "en/ftm"
    And the answer should list "ftm" in "en" as "on"

  Scenario: Setting on keeps the row while it has a title
    Given the override "en/ftm" is state "off", title "Feed", no order
    When "editor@curiouslearning.org" sets "ftm" in "en" to "on"
    Then the override "en/ftm" should be state "on", title "Feed", no order, by "editor@curiouslearning.org" at 12:00

  Scenario: A title is stored trimmed and an empty one clears it
    When "editor@curiouslearning.org" titles "ftm" in "en" "  Feed the Monster  "
    Then the override "en/ftm" should be state "on", title "Feed the Monster", no order, by "editor@curiouslearning.org" at 12:00
    And the answer should list "ftm" in "en" titled "Feed the Monster"
    When "editor@curiouslearning.org" titles "ftm" in "en" "   "
    Then there should be no override "en/ftm"
    And the answer should list "ftm" in "en" with its default title

  Scenario: A null title clears it and keeps the rest of the row
    Given the override "en/ftm" is state "off", title "Feed", no order
    When "editor@curiouslearning.org" clears the title of "ftm" in "en"
    Then the override "en/ftm" should be state "off", no title, no order, by "editor@curiouslearning.org" at 12:00

  Scenario: An unknown app key is not found
    Then setting "letter-trace" in "en" to "off" should raise a NotFoundError
    And titling "letter-trace" in "en" "X" should raise a NotFoundError
    And resetting "letter-trace" in "en" should raise a NotFoundError

  Scenario: A removed app whose packs are gone can be set back to on
    Given the override "es/crwp:old-book" is state "removed", no title, no order
    When "editor@curiouslearning.org" sets "crwp:old-book" in "es" to "on"
    Then there should be no override "es/crwp:old-book"

  Scenario: An order stores 1, 2, 3 on the rows whose order changes
    Given the override "en/ftm" is state "on", no title, order 2
    When "editor@curiouslearning.org" orders "en" as "ftm, crwp:the-cat"
    Then the override "en/ftm" should be state "on", no title, order 1, by "editor@curiouslearning.org" at 12:00
    And the override "en/crwp:the-cat" should be state "on", no title, order 2, by "editor@curiouslearning.org" at 12:00
    And the answer should list the apps of "en" as "ftm, crwp:the-cat"

  Scenario: Rows whose order does not change are not written
    Given the override "en/crwp:the-cat" is state "on", no title, order 1 at 08:00
    When "editor@curiouslearning.org" orders "en" as "crwp:the-cat, ftm"
    Then the override "en/crwp:the-cat" should have been written at 08:00

  Scenario Outline: An order that is not exactly the non-removed apps is refused and nothing changes
    Given the override "en/ftm" is state "on", no title, order 5
    And the override "en/crwp:old" is state "removed", no title, no order
    When "editor@curiouslearning.org" orders "en" as "<order>"
    Then a ValidationError should have been raised naming "<problem>"
    And the override "en/ftm" should still have order 5
    And there should still be no override "en/crwp:the-cat"

    Examples:
      | order                         | problem                                 |
      | ftm                           | "crwp:the-cat" is missing               |
      | ftm, crwp:the-cat, zz         | "zz" is not one of the language's apps  |
      | ftm, crwp:the-cat, crwp:old   | "crwp:old" is not one of the language's apps |
      | ftm, crwp:the-cat, ftm        | "ftm" is named more than once           |

  Scenario: A removed app keeps its saved order when the others are ordered
    Given the override "en/crwp:the-cat" is state "removed", no title, order 7
    When "editor@curiouslearning.org" orders "en" as "ftm"
    Then the override "en/crwp:the-cat" should be state "removed", no title, order 7, by "editor@curiouslearning.org" at 09:00

  Scenario: Resetting deletes the row; a listed app without a row is already automatic
    Given the override "en/ftm" is state "off", title "Feed", order 3
    When "ftm" in "en" is reset
    Then there should be no override "en/ftm"
    When "crwp:the-cat" in "en" is reset
    Then there should be no override "en/crwp:the-cat"

  # #121 T022 (Story 8): with the language manifests wired in, every change also changes the language's manifest (one
  # version each, who recorded), and the old choices are kept in step so the previous image publishes the same games,
  # titles and order. The manifests are made from the lists at the start, as the change-over does.

  Scenario: Switching off, retitling and ordering change the language manifest's games, one version each (Story 8, scenario 2)
    Given the changes also go to the language manifests
    When "editor@curiouslearning.org" sets "ftm" in "en" to "off"
    And "editor@curiouslearning.org" titles "crwp:the-cat" in "en" "  Cat  "
    And "editor@curiouslearning.org" orders "en" as "crwp:the-cat, ftm"
    Then the language manifest of "en" should list "crwp:the-cat (Cat), ftm (off)" at version 4, by "editor@curiouslearning.org"
    And the override "en/ftm" should be state "off", no title, order 2, by "editor@curiouslearning.org" at 12:00
    And the override "en/crwp:the-cat" should be state "on", title "Cat", order 1, by "editor@curiouslearning.org" at 12:00

  Scenario: Removed, an app leaves the manifest; switched on again it is added at the end with its saved title (Story 8, scenarios 3 and 4)
    Given the changes also go to the language manifests
    And the override "en/ftm" is state "on", title "Feed", no order
    When "editor@curiouslearning.org" sets "ftm" in "en" to "removed"
    Then the language manifest of "en" should list "crwp:the-cat" at version 2, by "editor@curiouslearning.org"
    When "editor@curiouslearning.org" sets "ftm" in "en" to "on"
    Then the language manifest of "en" should list "crwp:the-cat, ftm (Feed)" at version 3, by "editor@curiouslearning.org"
    And the game "ftm" of the language manifest of "en" should pin the newest version of each part
    And the override "en/ftm" should be state "on", title "Feed", order 2, by "editor@curiouslearning.org" at 12:00
    And the override "en/crwp:the-cat" should be state "on", no title, order 1, by "editor@curiouslearning.org" at 12:00
    And the previous image should list the apps of "en" as the language manifest does

  Scenario: Reset switches the game on and drops its title, keeping its place
    Given the changes also go to the language manifests
    And "editor@curiouslearning.org" sets "ftm" in "en" to "off"
    And "editor@curiouslearning.org" titles "ftm" in "en" "Feed"
    When "ftm" in "en" is reset by "admin@curiouslearning.org"
    Then the language manifest of "en" should list "ftm, crwp:the-cat" at version 4, by "admin@curiouslearning.org"
    And there should be no override "en/ftm"
    And the previous image should list the apps of "en" as the language manifest does

  Scenario: An app with no language pack changes only its old choice; a title for a game not in the manifest is not found
    Given the changes also go to the language manifests
    And the override "es/crwp:old-book" is state "removed", no title, no order
    When "editor@curiouslearning.org" sets "crwp:old-book" in "es" to "on"
    Then there should be no override "es/crwp:old-book"
    And the language manifest of "es" should list "ftm" at version 1, by "system"
    Given "editor@curiouslearning.org" sets "ftm" in "es" to "removed"
    Then titling "ftm" in "es" "X" should raise a NotFoundError
    And the override "es/ftm" should be state "removed", no title, no order, by "editor@curiouslearning.org" at 12:00

  Scenario: A language that has lost its language manifest gets it back with the first change (T047)
    Given the changes also go to the language manifests
    And the language manifest of "sw" is gone
    When "editor@curiouslearning.org" sets "crwp:my-family" in "sw" to "off"
    Then the language manifest of "sw" should list "crwp:my-family (off)" at version 2, by "editor@curiouslearning.org"
