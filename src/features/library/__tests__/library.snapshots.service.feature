Feature: Snapshot service (spec 019)
  The service names a snapshot after the UTC day of its clock, works with hyphenated language codes, and its digest
  depends only on the library's content.

  Background:
    Given a snapshot service for the language "pt-BR" with the syllable "ba"

  Scenario: The id uses the UTC day, whatever the clock's offset
    Given the clock reads "2026-11-06T23:30:00-05:00"
    When I create a snapshot by "ed@example.org"
    Then the snapshot id should be "pt-BR-2026-11-07.1"
    And the snapshot day should be "2026-11-07"

  Scenario: A hyphenated language code is part of the id and the snapshot is found by it
    Given the clock reads "2026-11-06T09:00:00Z"
    When I create a snapshot by "ed@example.org"
    Then the snapshot id should be "pt-BR-2026-11-06.1"
    And getting "pt-BR-2026-11-06.1" should give the same snapshot
    And the latest snapshot of "pt-BR" should be "pt-BR-2026-11-06.1"
    And the latest snapshot id of "pt-BR" should be "pt-BR-2026-11-06.1"

  Scenario: The digest follows the content: an edit and its undo give the first digest again
    Given the clock reads "2026-11-06T09:00:00Z"
    When I create a snapshot by "ed@example.org"
    And I remember the digest
    And I rename the syllable "ba" to "be"
    And I create a snapshot by "ed@example.org"
    Then the digest should differ from the remembered one
    When I rename the syllable "be" to "ba"
    And I create a snapshot by "ed@example.org"
    Then the snapshot id should be "pt-BR-2026-11-06.3"
    And the digest should equal the remembered one

  Scenario: What the letters' audio fingerprints are made of is kept before the snapshot copies them (Git Issue #39)
    When I create a snapshot by "ed@example.org"
    Then the audio of "pt-BR" should have been settled once, before the snapshot

  Scenario: An unknown language is a validation error and a missing snapshot is not found
    When I try to create a snapshot of "zz"
    Then a "ValidationError" should be raised
    When I try to get the snapshot "pt-BR-2020-01-01.1"
    Then a "NotFoundError" should be raised
    When I try to get the latest snapshot of "pt-BR"
    Then a "NotFoundError" should be raised
    And the latest snapshot id of "pt-BR" should be none

  Scenario: The list carries counts per type and no items
    Given the clock reads "2026-11-06T09:00:00Z"
    When I create a snapshot by "ed@example.org"
    Then the first listed snapshot should count 1 syllable and 0 words

  Scenario: The creator is shown only when the reader may see it
    When I create a snapshot by "ed@example.org"
    Then reading the snapshot "pt-BR-2026-11-06.1" with the author hidden should give no creator
    And reading the latest snapshot of "pt-BR" with the author hidden should give no creator
    And listing the snapshots of "pt-BR" with the author hidden should give no creator
    And reading the snapshot "pt-BR-2026-11-06.1" with the author shown should give "ed@example.org"
