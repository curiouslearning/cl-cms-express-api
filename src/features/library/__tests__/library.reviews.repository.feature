Feature: Review repository (Git Issue #40)
  Every review of an asset or of one of its recording versions is an entry; entries are only added. The state of each is
  the newest entry that set one. Mock and Postgres implementations both pass these scenarios.

  Background:
    Given an empty review repository

  Scenario: An asset's entries and its recordings' are listed newest first, as they were stored
    When "w1" is set to "aiChecked"
    And the recording "v1" of "w1" is set to "problemFound"
    And "w1" is only commented on
    And "w2" is set to "nativeReviewed"
    Then the entries of "w1" should be "comment, v1 problemFound, aiChecked"
    And the entries of "w3" should be ""
    And the first entry of "w2" should be found as it was stored

  Scenario: A page of an asset's entries, with how many there are
    When "w1" is set to "aiChecked"
    And the recording "v1" of "w1" is set to "problemFound"
    And "w1" is only commented on
    And "w2" is set to "nativeReviewed"
    Then the entries of "w1" from 1, at most 1, should be "v1 problemFound" of 3
    And the entries of "w1" from 3, at most 5, should be "" of 3
    And the entries of "w3" from 0, at most 5, should be "" of 0

  Scenario: The current states of a language are each asset's own newest one; comments and recordings change none
    When "w1" is set to "aiChecked"
    And "w1" is set to "nativeReviewed"
    And "w1" is only commented on
    And the recording "v1" of "w1" is set to "problemFound"
    And the recording "v2" of "w2" is set to "nativeReviewed"
    And the recording "v2" of "w2" is set to "aiChecked"
    And "w3" is only commented on
    And "f1" of "fr" is set to "aiChecked"
    Then the current states of "en" should be "w1 nativeReviewed"
    And the current states of "fr" should be "f1 aiChecked"
    And the current states of the recordings of "en" should be "v1 problemFound, v2 aiChecked"
    And the current states of the recordings of "fr" should be ""
    And a current state of "en" or of the asset "w1" should hold only what a list needs

  Scenario: The current states of one asset are its own and each of its recordings' newest one
    When "w1" is set to "aiChecked"
    And "w1" is set to "nativeReviewed"
    And the recording "v1" of "w1" is set to "problemFound"
    And the recording "v1" of "w1" is set to "aiChecked"
    And the recording "v2" of "w1" is set to "nativeReviewed"
    And "w1" is only commented on
    And "w2" is set to "problemFound"
    Then the current states of the asset "w1" should be "v1 aiChecked, v2 nativeReviewed, w1 nativeReviewed"
    And the current states of the asset "w3" should be ""

  Scenario: An entry is refused over a state it may not replace, of its own target only
    Given "w1" is set to "nativeReviewed"
    Then setting "w1" to "aiChecked" unless it is "nativeReviewed, problemFound" should report "refused nativeReviewed"
    And setting the recording "v1" of "w1" to "aiChecked" unless it is "nativeReviewed, problemFound" should report "added"
    And the entries of "w1" should be "v1 aiChecked, nativeReviewed"

  Scenario: An entry for an asset that was deleted, or its recording, is refused in the write itself
    Given "w1" is set to "aiChecked"
    When the asset "w1" is deleted
    Then setting "w1" to "nativeReviewed" unless it is "problemFound" should report "no-asset"
    And setting the recording "v1" of "w1" to "aiChecked" unless it is "problemFound" should report "no-asset"
    And the entries of "w1" should be "aiChecked"

  Scenario: An entry's time is taken when its turn comes, so the times follow the order
    When "w1" is set to "aiChecked" 20 times at once, by a clock that moves on at each reading
    Then the times of the entries of "w1" should follow their order

  Scenario: An entry that may not replace a state never lands above it, written at the same time, 20 times
    When 20 assets are set to "nativeReviewed" while each is set to "aiChecked" unless it is "nativeReviewed"
    Then the current state of each should be "nativeReviewed"
    When a recording of each of the 20 assets is set to "nativeReviewed" while it is set to "aiChecked" unless it is "nativeReviewed"
    Then the current state of each recording should be "nativeReviewed"

  Scenario: An entry added in a unit of work is stored or undone with it (Git Issue #62)
    Given "w1" is set to "aiChecked"
    When "w1" is set to "nativeReviewed" in a unit that fails
    Then the entries of "w1" should be "aiChecked"
    When "w1" is set to "nativeReviewed" in a unit that finishes
    Then the entries of "w1" should be "nativeReviewed, aiChecked"
