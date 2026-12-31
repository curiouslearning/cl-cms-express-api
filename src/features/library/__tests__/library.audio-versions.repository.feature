Feature: Audio version repository (Git Issue #39)
  Every recording that was served is a version: a number per recording slot (an asset, or a grapheme's sound), written
  inside the unit that serves it. Rows are only added. Mock and Postgres implementations both pass these scenarios.

  Background:
    Given an empty audio version repository

  Scenario: Versions are numbered per slot and listed by sound, newest first
    When the recordings "a, b" of the sound "s1" of the grapheme "g1" are recorded
    And the recording "c" of the sound "s2" of the grapheme "g1" is recorded
    And the recording "d" of the word "w1" is recorded
    Then the versions of "g1" should be "s1 2 b, s1 1 a, s2 1 c"
    And the versions of "w1" should be "- 1 d"
    And "w2" should have no version
    And the versions of the language "en" should be "a, b, c, d"
    And the versions of the language "fr" should be ""

  Scenario: A recording the slot already has is not recorded twice
    Given the recording "a" of the word "w1" is recorded
    When the recording "a" of the word "w1" is recorded
    Then the versions of "w1" should be "- 1 a"

  Scenario: A version is found by its id with what was stored
    Given the recording "a" of the word "w1" is recorded
    Then the version of the recording "a" should be found with its file, note, uploader and time
    And an unknown version should not be found

  Scenario: A unit that fails after the write undoes it, and the number is free again
    Given the recording "a" of the word "w1" is recorded
    When the recording "b" of the word "w1" is recorded in a unit that then fails
    Then the versions of "w1" should be "- 1 a"
    When the recording "c" of the word "w1" is recorded
    Then the versions of "w1" should be "- 2 c, - 1 a"

  Scenario: Two units that record one slot at the same time get different numbers
    When the recordings "a" and "b" of the word "w1" are recorded at the same time
    Then the word "w1" should have the version numbers "2, 1"
