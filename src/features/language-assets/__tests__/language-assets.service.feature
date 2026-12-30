Feature: A language's asset set and its apps' checks (CLT-130, F25)
  The set is every library item that a visible app's requirement rules match, plus every item a live content document
  of the language points at (PIN P2), each key once, sorted by key. Each visible app gets CLT-129's check of required
  versus available. It informs only: a check that can't run is reported, never thrown.

  Background:
    Given English has the visible apps "ftm" and "crwp:the-cat", and the hidden app "crwp:my-family"

  Scenario: The set joins every visible app's matched items, each key once, sorted by key
    Given "ftm" matches the grapheme items "en.grapheme.b, en.grapheme.a"
    And "crwp:the-cat" matches the grapheme items "en.grapheme.a"
    And "crwp:the-cat" matches the word items "en.word.cat"
    When the English asset set is worked out
    Then the assets should be "en.grapheme.a grapheme, en.grapheme.b grapheme, en.word.cat word"
    And the apps checked should be "ftm::en, crwp:the-cat::en"

  Scenario: A hidden app is neither checked nor in the set
    Given "crwp:my-family" matches the word items "en.word.dog"
    When the English asset set is worked out
    Then the assets should be ""
    And the apps checked should be "ftm::en, crwp:the-cat::en"

  Scenario: Items a live content document points at join the set
    Given "ftm" matches the grapheme items "en.grapheme.a"
    And a live content document of English points at the word items "en.word.sun"
    And a live content document of English points at the grapheme items "en.grapheme.a"
    When the English asset set is worked out
    Then the assets should be "en.grapheme.a grapheme, en.word.sun word"

  Scenario: Each app uses what its rules match and what its engine's documents point at (Git Issue #58)
    Given "ftm" matches the grapheme items "en.grapheme.b, en.grapheme.a"
    And "crwp:the-cat" matches the grapheme items "en.grapheme.a"
    And a live content document of the app linked to "ftm" points at the word items "en.word.sun"
    And a live content document of English points at the word items "en.word.moon"
    When the asset set of an app list of English is worked out
    Then "ftm::en" should use "en.grapheme.a, en.grapheme.b, en.word.sun"
    And "crwp:the-cat::en" should use "en.grapheme.a"

  Scenario: What an app uses is not said when its check could not run (Git Issue #58)
    Given "ftm" matches the grapheme items "en.grapheme.a"
    And the check of "crwp:the-cat" fails with "Engine not found"
    When the asset set of an app list of English is worked out
    Then "ftm::en" should use "en.grapheme.a"
    And it should not be said what "crwp:the-cat::en" uses

  Scenario: What each app uses is not part of the asset set's answer (Git Issue #58)
    When the English asset set is worked out
    Then the answer should not say what each app uses

  Scenario: An item that fails a check stays in the set, and the app's check names it by key
    Given "ftm" matches the grapheme items "en.grapheme.q"
    And "en.grapheme.q" has no recording
    When the English asset set is worked out
    Then the assets should be "en.grapheme.q grapheme"
    And the check of "ftm::en" should be "blocking", with "en.grapheme.q" failing "audioRequired"

  Scenario: An app with no requirement list says so
    When the English asset set is worked out
    Then the check of "ftm::en" should be "no-requirements"

  Scenario: A check that can't run is reported, not thrown
    Given the check of "crwp:the-cat" fails with "Unknown book"
    When the English asset set is worked out
    Then the check of "crwp:the-cat::en" should be "check-failed" with the message "Unknown book"
    And the check of "ftm::en" should be "no-requirements"

  Scenario: Any other error is not hidden
    Given the check of "ftm" breaks with "connection lost"
    When the English asset set is worked out
    Then it should fail with "connection lost"

  Scenario: More than one page of referenced items is read whole
    Given a live content document of English points at 450 word items
    When the English asset set is worked out
    Then the set should hold 450 assets

  Scenario: Each asset carries the size of its files, and the estimate is their sum
    Given "ftm" matches the grapheme items "en.grapheme.a, en.grapheme.b, en.grapheme.c"
    And the files of "en.grapheme.a" are 1000 bytes
    And the files of "en.grapheme.b" are 250 bytes
    When the English asset set is worked out
    Then the sizes should be "en.grapheme.a 1000, en.grapheme.b 250, en.grapheme.c 0"
    And the estimate should be 1250 bytes with 0 unknown sizes
    And the estimate should say what it leaves out

  Scenario: A file saved before sizes were kept makes its asset's size unknown: counted, never guessed
    Given "ftm" matches the grapheme items "en.grapheme.a, en.grapheme.b"
    And the files of "en.grapheme.a" are 1000 bytes and 1 file of unknown size
    And the files of "en.grapheme.b" are 250 bytes
    When the English asset set is worked out
    Then the sizes should be "en.grapheme.a unknown, en.grapheme.b 250"
    And the estimate should be 250 bytes with 1 unknown size

  Scenario: An item the library no longer lists has an unknown size
    Given "ftm" matches the grapheme items "en.grapheme.a"
    And the library lists no files for "en.grapheme.a"
    When the English asset set is worked out
    Then the sizes should be "en.grapheme.a unknown"

  Scenario: The library is opened once for the whole language, and every app's check reads it (CLT-130 review #3)
    Given "ftm" matches the grapheme items "en.grapheme.a"
    And "crwp:the-cat" matches the word items "en.word.cat"
    When the English asset set is worked out
    Then the library should have been opened once, for "en"
    And every app's check should have read the opened library

  Scenario: An Active language with a published app says Publish ships it (CLT-130 review #8)
    When the English asset set is worked out
    Then it should say Publish ships the language

  Scenario: A language that isn't Active is checked, but says Publish doesn't ship it (CLT-130 review #8)
    Given English is a draft
    When the English asset set is worked out
    Then it should say Publish doesn't ship the language
    And the apps checked should be "ftm::en, crwp:the-cat::en"

  Scenario: An unknown language is not found
    When the asset set of "xx" is worked out
    Then it should fail with "Unknown language"

  Scenario: One app's check, whatever its state, reads the library once (CLT-132)
    Given "crwp:my-family" matches the word items "en.word.dog"
    And "en.word.dog" has no recording
    When the check of the app "crwp:my-family" alone is worked out in English
    Then that check should be "blocking" for "crwp:my-family::en", with "en.word.dog" failing "audioRequired"
    And the library should have been opened once, for "en"

  Scenario: One app's check that can't run is reported, not thrown (CLT-132)
    Given the check of "crwp:the-cat" fails with "Unknown book"
    When the check of the app "crwp:the-cat" alone is worked out in English
    Then that check should be "check-failed" with the message "Unknown book"

  Scenario: One app's check does not hide any other error (CLT-132)
    Given the check of "ftm" breaks with "connection lost"
    When the check of the app "ftm" alone is worked out in English
    Then it should fail with "connection lost"

  Scenario: Several apps' checks, whatever their state, read the library once (#121 review: a manifest's checks)
    Given "crwp:my-family" matches the word items "en.word.dog"
    And "en.word.dog" has no recording
    And the check of "crwp:the-cat" fails with "Unknown book"
    When the checks of the apps "ftm, crwp:the-cat, crwp:my-family" are worked out together in English
    Then those checks should be "ftm::en no-requirements, crwp:the-cat::en check-failed, crwp:my-family::en blocking"
    And the check of "crwp:the-cat::en" among them should have the message "Unknown book"
    And the library should have been opened once, for "en"
    And every one of the 3 checks should have read the opened library

  Scenario: Several apps' checks read the library their caller has already opened (Git Issue #41)
    When the checks of the apps "ftm, crwp:the-cat" are worked out in English from an opened library
    Then those checks should be "ftm::en no-requirements, crwp:the-cat::en no-requirements"
    And the library should not have been opened
    And every one of the 2 checks should have read the opened library

  Scenario: Several apps' checks name what each rule counts and checks; one app's check, which a route answers, does not (Git Issue #41)
    Given "crwp:my-family" matches the word items "en.word.dog"
    When the checks of the apps "crwp:my-family" are worked out together in English
    Then the word rule among them should count the tag "word-tag", check a longest text of 8 and ask every item to pass
    When the check of the app "crwp:my-family" alone is worked out in English
    Then that check's rules should not say what they count or check

  Scenario: Checking no apps reads nothing (#121 review)
    When the checks of the apps "" are worked out together in English
    Then those checks should be ""
    And the library should not have been opened

  Scenario: Several apps' checks do not hide any other error (#121 review)
    Given the check of "ftm" breaks with "connection lost"
    When the checks of the apps "ftm, crwp:the-cat" are worked out together in English
    Then it should fail with "connection lost"
