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
