Feature: Library read service (spec 019)
  The read service joins the sources' assets with the registry's keys, filters, sorts and pages them in memory, and
  fails loudly for an asset that has no live registry row. It never writes.

  Background:
    Given a library with these registered assets in "en":
      | id | type | text   | gloss | tags        | audio   | updated              |
      | w1 | word | apple  | fruit | noun, food  | linked  | 2026-11-01T00:00:00Z |
      | w2 | word | Apple  |       |             | missing | 2026-11-03T00:00:00Z |
      | w3 | word | banana |       | noun        | missing | 2026-11-02T00:00:00Z |
      | s1 | sentence | I eat |    |             | missing | 2026-11-02T12:00:00Z |

  Scenario: The text order is locale-aware, then by id
    When I list the "word" assets
    Then the texts should be "apple, Apple, banana"

  Scenario: Newest first by update time
    When I list the "word" assets sorted by "updatedAt"
    Then the texts should be "Apple, banana, apple"

  Scenario: Search is a case-insensitive contains and the tag filter is exact
    When I list the "word" assets matching "APP"
    Then the texts should be "apple, Apple"
    When I list the "word" assets with the tag "food"
    Then the texts should be "apple"

  Scenario: A page and the total of all matches
    When I list the "word" assets with limit 2 and offset 1
    Then the texts should be "Apple, banana"
    And the total should be 3

  Scenario: Summary counts per type with missing audio
    When I read the summary
    Then the count of "word" should be 3 with 2 missing audio
    And the count of "sentence" should be 1 with 1 missing audio
    And the count of "syllable" should be 0 with 0 missing audio

  Scenario: An asset without a live registry row makes the list fail loudly
    Given the registry row of "w3" is retired
    When I try to list the "word" assets
    Then the read should fail mentioning "w3"

  Scenario: Keys come from the registry
    When I list the "word" assets
    Then the key of "w1" should be "en.word.apple"

  Scenario: The summary asks each source once, not once per asset type
    When I read the summary
    Then every source should have been listed exactly once

  Scenario: A language opened once answers its lists like the plain list, from one read of each source (CLT-130)
    When I open the "en" library
    Then its list of "word" assets with the tag "noun" should equal the plain list
    And its list of "sentence" assets should equal the plain list
    And its list of "word" assets with limit 2 and offset 1 should equal the plain list
    And every source should have been listed exactly once by the opened library, and its lists should have read nothing more

  Scenario: What the checks and Publish read never asks for the reviews (Git Issue #40)
    When I read the "word" items for a check
    And I open the "en" library
    Then its list of "word" assets should equal the plain list without the reviews
    And the reviews should have been read once, by the plain list

  Scenario: An asset's detail reads the reviews of that asset, not of its language (Git Issue #40)
    When I read the detail of "w1"
    Then the reviews read should be those of "w1" only

  Scenario: An asset deleted while its marker is read has none; one the sources lost fails loudly (Git Issue #40)
    Given "w1" is deleted while the sources are asked for it
    Then "w1" should have no content marker
    Given the sources do not have "w2"
    When I try to read the content marker of "w2"
    Then the read should fail mentioning "has a live registry row but no asset"

  Scenario: A language opened once answers its sizes and word segments too (CLT-130)
    When I open the "en" library
    Then its sizes should cover "en.word.apple, en.word.apple-2, en.word.banana, en.sentence.i-eat"
    And its word segments should cover "w1, w2, w3"

  Scenario: A language opened once works a list out once for all its pages, and again for another filter (Git Issue #41)
    When I open the "en" library
    Then the pages of its words of one item each should be "w1, w2, w3", worked out once
    And its words with the tag "food" should be "w1", with 1 match

  Scenario: What a language opened once still needs recorded: a letter names its unrecorded sounds, phonemes and UI text are left out (Git Issue #41)
    Given the phonemes "ph1 /a/, ph2 /ei/" and the UI text "u1", none with audio
    And the letter "g1" with the sounds:
      | id  | phoneme | audio |
      | so1 | ph1     | yes   |
      | so2 | ph2     | no    |
    And the letter "g2" with the sounds:
      | id  | phoneme | audio |
      | so3 | ph1     | yes   |
    And these media drafts wait for review:
      | asset | field | sound |
      | w2    | image |       |
      | w3    | audio |       |
      | g1    | image |       |
      | g1    | audio | so2   |
    When I open the "en" library
    Then its items to record, with the recordings waiting for review, should be:
      | item                 | draft | sounds                         |
      | w2 en.word.apple-2   | no    |                                |
      | w3 en.word.banana    | yes   |                                |
      | s1 en.sentence.i-eat | no    |                                |
      | g1 en.grapheme.g1    |       | so2 en.phoneme.ei /ei/ waiting |
