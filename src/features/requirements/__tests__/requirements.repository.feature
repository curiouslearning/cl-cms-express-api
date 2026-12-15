Feature: Requirements repository contract (Git Issue #72)
  Every RequirementsRepository implementation (the in-memory mock and Postgres) stores the versions of requirements
  lists and their activations the same way. A scope is an engine's own list ("crwp") or one book's list
  ("crwp/the-cat"). Each scenario starts from an empty repository.

  Background:
    Given an empty requirements repository

  Scenario: Each scope numbers its versions from 1
    When versions are saved for "crwp", "crwp/the-cat", "crwp", "ftm" and "crwp"
    Then the saved revisions should be "1, 1, 2, 1, 3"

  Scenario: Versions are listed newest first, and found by revision
    Given 3 versions of "crwp"
    Then the versions of "crwp" should be "3, 2, 1"
    And revision 2 of "crwp" should be found
    And revision 9 of "crwp" should not be found

  Scenario: A version reads back with every field as saved
    When a version of "crwp/the-cat" is saved with every field set
    Then the saved version should come back as given, with revision 1
    And revision 1 of "crwp/the-cat" should read back as saved
    And the versions of "crwp/the-cat" should read back as saved

  Scenario: Activations are listed newest first, in the order they were made, even at the same moment
    Given 3 versions of "crwp"
    When revisions 1, 3 and 2 of "crwp" are activated in that order, at the same moment
    Then the activations of "crwp" should be "2 after 3, 3 after 1, 1 after none"
    And the newest activation of "crwp" should read back with every field as given

  Scenario: An engine's list and its book's list keep their own versions and activations
    Given 2 versions of "crwp"
    And 1 version of "crwp/the-cat"
    When revision 2 of "crwp" is activated
    Then the versions of "crwp/the-cat" should be "1"
    And the activations of "crwp/the-cat" should be ""
    And the versions of "ftm" should be ""
    And the activations of "crwp" should be "2 after none"

  Scenario: Changing a row read back changes nothing stored
    Given 1 version of "crwp"
    And revision 1 of "crwp" is activated
    When every row read back for "crwp" is changed
    Then revision 1 of "crwp" should still read back as first saved
    And the activations of "crwp" should be "1 after none"
