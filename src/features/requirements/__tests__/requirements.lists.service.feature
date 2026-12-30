Feature: Saving, activating and checking requirements lists (CLT-129 POC)
  An admin saves an engine's list, or a book's, as its next version. One version is active: a list's first version
  activates itself, and later ones wait for an admin (D3). Every save and activation is logged. A book's rules replace
  the engine's rule with the same key, and the rest are added (D2). Lists can also come from a file (D4).

  Background:
    Given the engine "ftm", and the engine "crwp" with the book "my-family"
    And English has 2 letters with audio

  Scenario: Until a list is saved, the built-in draft is used
    When the "ftm" list is read
    Then it should be the built-in draft, with no version number

  Scenario: A list's first version is active, and the check uses it
    When an admin saves a "ftm" list needing 2 letters
    Then saving should succeed with version 1, active
    And checking "ftm" in English should use version 1 and be "complete"

  Scenario: A later version waits until an admin activates it
    Given an admin saved a "ftm" list needing 2 letters
    When an admin saves a "ftm" list needing 3 letters
    Then saving should succeed with version 2, not active
    And checking "ftm" in English should use version 1 and be "complete"
    When an admin activates version 2 of "ftm"
    Then checking "ftm" in English should use version 2 and be "blocking"

  Scenario: The log lists every save and activation, newest first
    Given an admin saved a "ftm" list needing 2 letters
    And an admin saved a "ftm" list needing 3 letters
    When an admin activates version 2 of "ftm"
    Then the "ftm" log should read "activated 2, saved 2, activated 1, saved 1"

  Scenario: A save started from an older version is refused
    Given an admin saved a "ftm" list needing 2 letters
    And an admin saved a "ftm" list needing 3 letters
    When an admin saves a "ftm" list needing 4 letters, started from version 1
    Then saving should fail with "changed since you started"

  Scenario: Saving for an unknown engine or book is not found
    When an admin saves a "nope" list needing 1 letter
    Then saving should fail with "Unknown engine"
    When an admin saves a list needing 1 letter for the book "nope" of "crwp"
    Then saving should fail with "Unknown book"

  Scenario: Two rules can't share a key
    When an admin saves a "ftm" list with two rules keyed "letters"
    Then saving should fail with "used twice"

  Scenario: A dry run checks a list and stores nothing
    When an admin dry-runs a "ftm" list needing 3 letters in English
    Then the dry run should be "blocking"
    And "ftm" should have 0 saved versions

  Scenario: A book replaces an engine rule with the same key and adds its other rules
    Given the "crwp" list has the rules "letters:grapheme:1, words:word:0"
    And the book "my-family" of "crwp" has the rules "letters:grapheme:3, sounds:phoneme:0"
    When the book "my-family" of "crwp" is checked in English
    Then the checked rules should be "letters replaced by the book needing 3, words from the engine needing 0, sounds added by the book needing 0"

  Scenario: A book with no list of its own is checked against its engine's list
    Given the "crwp" list has the rules "letters:grapheme:1"
    When the book "my-family" of "crwp" is checked in English
    Then the checked rules should be "letters from the engine needing 1"

  Scenario: The asset check names each rule's matched items by id and key, and the plain check does not (CLT-130)
    Given the "crwp" list has the rules "letters:grapheme:1, words:word:0"
    When "crwp" is checked for assets in English
    Then the rule "letters" should have matched "g0 en.grapheme.g0, g1 en.grapheme.g1"
    And the rule "words" should have matched nothing
    And the rule "letters" should carry the list's own rule, for 1 grapheme
    And the plain check of "crwp" in English should name no matched items
    And the dry run of "crwp" in English should name no matched items

  Scenario: The asset check reads a library already opened for the language, not its own (CLT-130 review #3)
    Given the "crwp" list has the rules "letters:grapheme:1"
    When "crwp" is checked for assets in English with a library opened for it holding the letter "r0"
    Then the rule "letters" should have matched "r0 en.grapheme.r0"
    And the service's own library should not have been read for that check

  Scenario: A rule whose "used by" app is gone matches nothing for the asset check either (CLT-130)
    Given the "ftm" list has a letters rule used by the app "40000000-0000-4000-8000-000000000001"
    And the app "40000000-0000-4000-8000-000000000001" is deleted
    When "ftm" is checked for assets in English
    Then the rule "letters" should have matched nothing

  Scenario: An imported file is saved, and importing the same rules again saves nothing
    When an admin imports a file for "ftm" needing 2 letters
    Then the import should have saved version 1 from "import", active
    When an admin imports a file for "ftm" needing 2 letters
    Then the import should have saved nothing

  Scenario: A ZIP's requirements file becomes a version that waits for an admin
    When an engine ZIP for "ftm" carries a requirements file needing 2 letters
    Then the package should be "saved" as version 1
    And version 1 of "ftm" should be from "package", not active
    And the "ftm" list should still be the built-in draft
    When an engine ZIP for "ftm" carries a requirements file needing 2 letters
    Then the package should be "unchanged" as version 1

  Scenario: A ZIP without a requirements file, or with a broken one, changes nothing
    When an engine ZIP for "ftm" carries no requirements file
    Then the package should be "none"
    When an engine ZIP for "ftm" carries a broken requirements file
    Then the package should be "invalid"
    And "ftm" should have 0 saved versions

  Scenario: A stones check counts each word's stones
    Given English has the words "ship" in 4 stones and "ella" in 3 stones
    When an admin dry-runs a "ftm" list of words with at most 3 stones in English
    Then the dry run's "words" rule should have 2 matching and 1 passing

  Scenario: A file with a stones check on a letters rule is refused
    When an engine ZIP for "ftm" carries a requirements file with a stones check on letters
    Then the package should be "invalid"
    And the package message should mention "words only"
    And "ftm" should have 0 saved versions

  Scenario: Saying "not every item must pass" matches a version that doesn't say it
    Given an admin saved a "ftm" list needing 2 letters
    When an admin imports a file for "ftm" needing 2 letters, saying not every item must pass
    Then the import should have saved nothing

  Scenario: A save on top of a ZIP's version that nobody activated waits for an admin
    When an engine ZIP for "ftm" carries a requirements file needing 2 letters
    And an admin saves a "ftm" list needing 3 letters
    Then saving should succeed with version 2, not active
    And the "ftm" list should still be the built-in draft

  Scenario Outline: A file is refused when a rule breaks the library's own limits
    When an engine ZIP for "ftm" carries a requirements file whose rule has <problem>
    Then the package should be "invalid"
    And the package message should mention "<message>"
    And "ftm" should have 0 saved versions

    Examples:
      | problem                         | message                        |
      | a tag on letters                | A tag filter is for words only |
      | audio required twice            | used more than once            |
      | a 41-character tag on words     | at most 40 characters          |
      | a used by that is not an app id | an app id                      |
      | a rule for UI text              | assetType: Invalid option      |

  Scenario: A game's list can't be empty; a book's can, and then changes nothing
    When an admin saves an empty "ftm" list
    Then saving should fail with "at least one rule"
    When an engine ZIP for "ftm" carries a requirements file with no rules
    Then the package should be "invalid"
    When an admin saves an empty list for the book "my-family" of "crwp"
    Then saving should succeed with version 1, active

  Scenario: Saving a rule used by an app that doesn't exist is refused
    When an admin saves a "ftm" list of letters used by the app "40000000-0000-4000-8000-0000000000aa"
    Then saving should fail with "Unknown app"

  Scenario: A rule whose app was deleted since matches nothing, and says so
    Given the "ftm" list has a letters rule used by the app "40000000-0000-4000-8000-000000000001"
    And the app "40000000-0000-4000-8000-000000000001" is deleted
    When "ftm" is checked in English
    Then the "letters" rule should have 0 matching and say "no longer exists"

  Scenario: A ZIP whose file equals an older version saves nothing and names that version
    Given an admin saved a "ftm" list needing 2 letters
    And an admin saved a "ftm" list needing 3 letters
    When an engine ZIP for "ftm" carries a requirements file needing 2 letters
    Then the package should be "unchanged" as version 1
    And "ftm" should have 2 saved versions

  Scenario: A game or a book with no list in use answers "no requirements", not an error
    When "crwp" is checked in the language "en"
    Then the check should say "no-requirements" with no rules
    When the book "my-family" of "crwp" is checked in the language "en"
    Then the check should say "no-requirements" with no rules

  Scenario: An unknown language or book is still an error, even when there is no list
    When "crwp" is checked in the language "xx"
    Then the check should fail with "Unknown language"
    When the book "nope" of "crwp" is checked in the language "en"
    Then the check should fail with "Unknown book"

  Scenario Outline: Reading a list or a version, or activating one, names an unknown game or book (Git Issue #72)
    When an admin <request> of <whose>
    Then it should fail with "<message>"

    Examples:
      | request             | whose                          | message                               |
      | reads the list      | the engine "nope"              | Unknown engine "nope"                 |
      | reads version 1     | the engine "nope"              | Unknown engine "nope"                 |
      | activates version 1 | the engine "nope"              | Unknown engine "nope"                 |
      | reads the list      | the book "nope" of "crwp"      | Unknown book "nope" for engine "crwp" |
      | reads version 1     | the book "nope" of "crwp"      | Unknown book "nope" for engine "crwp" |
      | activates version 1 | the book "nope" of "crwp"      | Unknown book "nope" for engine "crwp" |
      | reads version 1     | the book "my-family" of "nope" | Unknown engine "nope"                 |

  Scenario Outline: A known game or book without that list or version keeps its own answer (Git Issue #72)
    When an admin <request> of <whose>
    Then it should fail with "<message>"

    Examples:
      | request             | whose                          | message                                               |
      | reads the list      | the engine "crwp"              | No requirements for engine "crwp"                     |
      | reads the list      | the book "my-family" of "crwp" | No requirements for book "my-family" of engine "crwp" |
      | reads version 7     | the engine "ftm"               | No version 7 for engine "ftm"                         |
      | activates version 7 | the book "my-family" of "crwp" | No version 7 for book "my-family" of engine "crwp"    |
