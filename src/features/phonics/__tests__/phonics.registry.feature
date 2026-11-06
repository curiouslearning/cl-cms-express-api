Feature: Phonics writes keep the asset registry in step (spec 019)
  Every asset write and its registry row commit in one transaction. A registry that performs its write and then
  fails must leave both the assets and the registry exactly as they were, on the mock and on Postgres.

  Background:
    Given a phonics repository wired to a registry

  Scenario: The base seed is registered
    Then every seeded grapheme and phoneme of "en" has a live registry row

  Scenario Outline: A write whose registry call fails changes nothing
    Given the registry will fail after "<call>"
    When I try to "<operation>"
    Then the operation should have failed
    And the assets and the registry should be unchanged

    Examples:
      | call     | operation                         |
      | register | create a grapheme                 |
      | register | create a phoneme                  |
      | register | create a word                     |
      | touch    | rename a grapheme                 |
      | touch    | rename a phoneme                  |
      | touch    | rename a word                     |
      | touch    | add a sound                       |
      | touch    | link audio to a sound             |
      | touch    | link an image to a grapheme       |
      | touch    | delete a sound                    |
      | touch    | change the segments of a word     |
      | retire   | delete a grapheme                 |
      | retire   | delete a phoneme                  |
      | retire   | delete a word                     |

  Scenario: A taken text leaves no registry row
    When I create a word "cat" in "en"
    And I create a word "cat" in "en"
    Then the registry should hold 1 live row of type "word" for "en"

  Scenario: After every successful write the registry equals the recomputed facts
    When I create a word "cat" in "en"
    And I rename the word "cat" to "cats"
    And I link audio to the sound "c"
    And I link an image to the grapheme "c"
    And I add a sound to the grapheme "c"
    And I rename the phoneme "c" to "see"
    Then every live asset of "en" has a live registry row with matching text and fingerprints

  Scenario: Concurrent audio updates on sibling sounds leave the registry equal to the committed sounds
    When two sounds of the grapheme "c" get new audio at the same moment, 25 rounds in a row
    Then after every round the registry audio fingerprint of "c" equals the one recomputed from its sounds

  Scenario: Deleting retires the registry row and keeps the key
    When I create a word "cat" in "en"
    And I delete the word "cat"
    Then the registry row of the word "cat" is retired
    And the registry key of the word "cat" is "en.word.cat"
