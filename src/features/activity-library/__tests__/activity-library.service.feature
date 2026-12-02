Feature: The activity library (CLT-132, F6)
  Uploads organized as a three-tier tree: engine → book (the book player's cores) → language. The book player is one
  kind of game. A tree line reads "<slug> <title> <kind> <initialized|new> engine <count>/<newest>", a book line
  "book <slug> <title> <initialized|new> core <count>/<newest>", a language line "lang <code> <name> <count>/<newest>";
  "-" is "none".

  Background:
    Given the languages are named "en English, fr French, sw Swahili"

  Scenario: A game lists its engine tier and its languages
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has engine versions 1, 2
    And "ftm" has "fr" lang versions 1
    And "ftm" has "en" lang versions 1, 2, 3
    When the tree is read
    Then the tree should be:
      """
      ftm Feed The Monster game initialized engine 2/v2
        lang en English 3/v3
        lang fr French 1/v1
      """

  Scenario: The book player is a kind of game whose books hold its core and language tiers
    Given the engine "crwp" titled "Curious Reader" with a core level
    And "crwp" has the book "the-cat" titled "The Cat"
    And "crwp" has the book "my-family" titled "My Family"
    And "crwp" has engine versions 1
    And "crwp" book "the-cat" has core versions 1
    And "crwp" book "the-cat" has "sw" lang versions 1
    And "crwp" book "the-cat" has "en" lang versions 1, 2
    When the tree is read
    Then the tree should be:
      """
      crwp Curious Reader book-player initialized engine 1/v1
        book my-family My Family initialized core 0/-
        book the-cat The Cat initialized core 1/v1
          lang en English 2/v2
          lang sw Swahili 1/v1
      """

  Scenario: Reserved slugs with no upload are listed as new, titled by their slug
    Given the engine "crwp" titled "Curious Reader" with a core level
    And the engine slug "letter-trace" is reserved
    And the book slug "the-dog" of "crwp" is reserved
    When the tree is read
    Then the tree should be:
      """
      crwp Curious Reader book-player initialized engine 0/-
        book the-dog the-dog new core 0/-
      letter-trace letter-trace game new engine 0/-
      """

  Scenario: Uploads whose engine or book has no record still appear, titled by their slug
    Given "old-game" has engine versions 1
    And "old-game" has "en" lang versions 1
    And "old-books" book "a-book" has core versions 1
    When the tree is read
    Then the tree should be:
      """
      old-books old-books book-player new engine 0/-
        book a-book a-book new core 1/v1
      old-game old-game game new engine 1/v1
        lang en English 1/v1
      """

  Scenario: Engines and books sort by title, languages by name, a language without a name by its code
    Given the engine "zz" titled "Alphabet Game" without a core level
    And the engine "aa" titled "Zoo Game" without a core level
    And "zz" has "xx" lang versions 1
    And "zz" has "sw" lang versions 1
    And "zz" has "en" lang versions 1
    When the tree is read
    Then the tree should be:
      """
      zz Alphabet Game game initialized engine 0/-
        lang en English 1/v1
        lang sw Swahili 1/v1
        lang xx - 1/v1
      aa Zoo Game game initialized engine 0/-
      """
    And reading the tree again should give the same answer

  Scenario: A version gives its sizes, icon, uploader and date
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "en" lang versions 1
    And the "ftm" "en" lang version 1 was uploaded by "contributor@curiouslearning.org" with notes "First", 5000 bytes, a pack of 4000 bytes in 7 files and an icon
    When the tree is read
    Then the newest version of "ftm" "en" should be:
      """
      {
        "id": "ftm--en-lang-v1", "version": 1, "versionNotes": "First", "size": 5000, "packBytes": 4000,
        "fileCount": 7, "hasIcon": true, "uploadedBy": "contributor@curiouslearning.org",
        "createdAt": "2026-01-01T00:01:00.000Z"
      }
      """

  Scenario: A game's detail lists its engine versions newest first, its settings and its requirements in force
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has engine versions 1, 3, 2
    And "ftm" has "en" lang versions 1
    And the requirements in force for "ftm" are "built-in" revision "none" with 4 rules
    When the detail of "ftm" is read
    Then the detail's engine versions should be "v3, v2, v1"
    And the detail's languages should be "en"
    And the detail's settings should be:
      """
      { "orientation": "portrait", "userType": "child", "cacheable": true, "urlTemplate": "https://ftm.example.org/{lang}" }
      """
    And the detail's requirements should be:
      """
      { "source": "built-in", "revision": null, "ruleCount": 4 }
      """

  Scenario: A book player's detail gives the engine's list, and each book its core versions and its own list
    CLT-129 checks a book against the engine's list plus the book's own additions and replacements (review T008).
    Given the engine "crwp" titled "Curious Reader" with a core level
    And "crwp" has the book "the-cat" titled "The Cat"
    And "crwp" has the book "my-family" titled "My Family"
    And "crwp" book "the-cat" has core versions 1, 2
    And the requirements in force for "crwp" are "admin" revision "5" with 6 rules
    And the requirements in force for "crwp:the-cat" are "package" revision "3" with 2 rules
    When the detail of "crwp" is read
    Then the detail's book "the-cat" should have the core versions "v2, v1" and the requirements:
      """
      { "source": "package", "revision": 3, "ruleCount": 2 }
      """
    And the detail's book "my-family" should have the core versions "" and the requirements:
      """
      null
      """
    And the detail's requirements should be:
      """
      { "source": "admin", "revision": 5, "ruleCount": 6 }
      """

  Scenario: An engine with no list in force has no requirements; a reserved one has no settings
    Given the engine slug "letter-trace" is reserved
    When the detail of "letter-trace" is read
    Then the detail's settings should be:
      """
      null
      """
    And the detail's requirements should be:
      """
      null
      """

  Scenario: An unknown engine is not found
    When the detail of "nothing-here" is read
    Then it should fail as "NotFoundError" with "Unknown engine"

  Scenario: A game's language tier gives its versions, the language app and its library check
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "en" lang versions 1, 2
    And English has the app "ftm" "on", visible
    And the library check of "ftm" is "blocking"
    When the "ftm" "en" language tier is read
    Then the tier's heads should be:
      """
      {
        "engine": { "slug": "ftm", "title": "Feed The Monster", "kind": "game" },
        "book": null,
        "language": { "code": "en", "displayName": "English" }
      }
      """
    And the tier's versions should be "v2, v1"
    And the tier's app should be "ftm" "on", visible
    And the tier's library check should be "blocking"
    And the library check should have been run for "ftm" in "en"

  Scenario: A book's language tier is the book's app and the book's check
    Given the engine "crwp" titled "Curious Reader" with a core level
    And "crwp" has the book "the-cat" titled "The Cat"
    And "crwp" book "the-cat" has "en" lang versions 1
    And English has the app "crwp:the-cat" "on", visible
    And the library check of "crwp:the-cat" is "complete"
    When the "crwp" book "the-cat" "en" language tier is read
    Then the tier's heads should be:
      """
      {
        "engine": { "slug": "crwp", "title": "Curious Reader", "kind": "book-player" },
        "book": { "slug": "the-cat", "title": "The Cat" },
        "language": { "code": "en", "displayName": "English" }
      }
      """
    And the tier's app should be "crwp:the-cat" "on", visible
    And the tier's library check should be "complete"

  Scenario: An app that is off is still checked
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "en" lang versions 1
    And English has the app "ftm" "off", hidden
    And the library check of "ftm" is "complete"
    When the "ftm" "en" language tier is read
    Then the tier's app should be "ftm" "off", hidden
    And the tier's library check should be "complete"

  Scenario: A language that is not in the languages list has no library to check
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "xx" lang versions 1
    And "xx" has the app "ftm" "on", hidden
    When the "ftm" "xx" language tier is read
    Then the tier's app should be "ftm" "on", hidden
    And the tier's library check should be "none"
    And no library check should have been run

  Scenario: A language with no entry for the app has neither app nor check
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "en" lang versions 1
    When the "ftm" "en" language tier is read
    Then the tier's app should be "none"
    And the tier's library check should be "none"

  Scenario Outline: A language tier with no version is not found
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "en" lang versions 1
    And the engine "crwp" titled "Curious Reader" with a core level
    And "crwp" book "the-cat" has "en" lang versions 1
    When the "<engine>" book "<book>" "<code>" language tier is read
    Then it should fail as "NotFoundError" with "<message>"

    Examples:
      | engine  | book    | code | message           |
      | ftm     | -       | fr   | No language pack  |
      | ftm     | the-cat | en   | No language pack  |
      | crwp    | -       | en   | No language pack  |
      | crwp    | the-dog | en   | No language pack  |
      | nothing | -       | en   | Unknown engine    |

  Scenario: Uploads that do not fit the engine's core level are still listed (review T007)
    An engine re-uploaded with another core level keeps its earlier uploads, and Publish still ships them.
    Given the engine "crwp" titled "Curious Reader" without a core level
    And "crwp" book "the-cat" has core versions 1
    And "crwp" book "the-cat" has "en" lang versions 1
    And "crwp" has "sw" lang versions 1
    And the engine "ff" titled "Flip Flop" with a core level
    And "ff" has "en" lang versions 1
    When the tree is read
    Then the tree should be:
      """
      crwp Curious Reader game initialized engine 0/-
        book the-cat the-cat new core 1/v1
          lang en English 1/v1
        lang sw Swahili 1/v1
      ff Flip Flop book-player initialized engine 0/-
        lang en English 1/v1
      """
    When the "crwp" book "the-cat" "en" language tier is read
    Then the tier's versions should be "v1"
    When the "ff" "en" language tier is read
    Then the tier's versions should be "v1"

  Scenario: Names sort in the API's shared text order, as the language library does (review T009)
    Given the languages are named "ig Igbo, ja Japanese, yo Yoruba"
    And the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "yo" lang versions 1
    And "ftm" has "ja" lang versions 1
    And "ftm" has "ig" lang versions 1
    When the tree is read
    Then the tree should be:
      """
      ftm Feed The Monster game initialized engine 0/-
        lang ig Igbo 1/v1
        lang ja Japanese 1/v1
        lang yo Yoruba 1/v1
      """

  Scenario: The newest version is the one Publish picks, even on a tie (review T010)
    pickLiveVersion decides what goes live; on equal versions the greater id wins.
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "en" lang versions 1
    And the "ftm" "en" lang version 1 is stored again with the id "zz-later"
    When the tree is read
    Then the newest version of "ftm" "en" should have the id "zz-later"

  Scenario: A detail reads only its engine's uploads and books (review T012)
    Given the engine "ftm" titled "Feed The Monster" without a core level
    And "ftm" has "en" lang versions 1
    And the engine "crwp" titled "Curious Reader" with a core level
    And "crwp" book "the-cat" has "en" lang versions 1
    When the "ftm" "en" language tier is read
    Then the uploads and books should have been read for "ftm" only
