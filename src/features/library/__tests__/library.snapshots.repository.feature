Feature: Snapshot repository (spec 019, research R8)
  A snapshot is one transaction over the language's live registry rows: it computes a digest, returns the latest
  snapshot with `unchanged` when nothing differs, otherwise stores a new one with a copy of every row. Snapshots are
  immutable and there is no update or delete. Mock and Postgres implementations both pass these scenarios.

  Background:
    Given a library repository with snapshots and the library of "sw":
      | type     | text |
      | syllable | ba   |
      | syllable | bu   |
      | sentence | I eat |

  Scenario: The first snapshot of a day is number 1 and copies every live row
    When I create a snapshot of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-06.1" and it should be new
    And the snapshot should hold 3 assets, of day "2026-11-06" and number 1, created by "ed@example.org"
    And the snapshot items should be "sentence sw.sentence.i-eat, syllable sw.syllable.ba, syllable sw.syllable.bu"
    And every snapshot item should match its registry row

  Scenario: An identical library gives the latest snapshot again and creates nothing
    When I create a snapshot of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I create a snapshot of "sw" at "2026-11-06T10:00:00Z" by "other@example.org"
    Then the snapshot id should be "sw-2026-11-06.1" and it should be unchanged
    And "sw" should have 1 snapshot

  Scenario: A change gives the next number of the day; the old snapshot stays as it was
    When I create a snapshot of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I rename the syllable "ba" to "be"
    And I create a snapshot of "sw" at "2026-11-06T11:00:00Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-06.2" and it should be new
    And the snapshot "sw-2026-11-06.1" should still hold the text "ba" for the syllable key "sw.syllable.ba"
    And the snapshot "sw-2026-11-06.2" should hold the text "be" for the syllable key "sw.syllable.ba"

  Scenario: A new UTC day starts again at 1
    When I create a snapshot of "sw" at "2026-11-06T23:59:00Z" by "ed@example.org"
    And I rename the syllable "ba" to "be"
    And I create a snapshot of "sw" at "2026-11-07T00:01:00Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-07.1" and it should be new

  Scenario: A clock that reads an earlier day than the latest snapshot still sorts as the latest
    When I create a snapshot of "sw" at "2026-11-07T00:01:00Z" by "ed@example.org"
    And I rename the syllable "ba" to "be"
    And I create a snapshot of "sw" at "2026-11-06T23:59:59Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-07.2" and it should be new
    And the latest snapshot of "sw" should be "sw-2026-11-07.2"

  Scenario: A clock that steps back within a day still sorts the new snapshot as the latest
    When I create a snapshot of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I rename the syllable "ba" to "be"
    And I create a snapshot of "sw" at "2026-11-06T08:59:00Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-06.2" and it should be new
    And the latest snapshot of "sw" should be "sw-2026-11-06.2"

  Scenario: A deleted asset is left out of later snapshots and stays in earlier ones
    When I create a snapshot of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I delete the syllable "bu"
    And I create a snapshot of "sw" at "2026-11-06T10:00:00Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-06.2" and it should be new
    And the snapshot should hold 2 assets, of day "2026-11-06" and number 2, created by "ed@example.org"
    And the snapshot "sw-2026-11-06.1" should hold 3 assets

  Scenario: Latest, list and get
    When I create a snapshot of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I rename the syllable "ba" to "be"
    And I create a snapshot of "sw" at "2026-11-06T10:00:00Z" by "ed@example.org"
    Then the latest snapshot of "sw" should be "sw-2026-11-06.2"
    And the snapshots of "sw" newest first should be "sw-2026-11-06.2, sw-2026-11-06.1" with a total of 2
    And a page of 1 snapshot from offset 1 should be "sw-2026-11-06.1" with a total of 2
    And the snapshot "sw-2026-11-06.9" should not exist
    And "fr" should have no latest snapshot

  Scenario: An unknown language is refused
    When I create a snapshot of "zz" at "2026-11-06T09:00:00Z" by "ed@example.org"
    Then the snapshot should be refused as "no-language"

  Scenario: Two creates at the same time give one new snapshot and one unchanged
    When two snapshots of "sw" are created at the same time
    Then exactly one should be new and the other unchanged with the same id
    And "sw" should have 1 snapshot

  Scenario: A create racing an asset write is wholly in or wholly out
    When a snapshot of "sw" is created while a syllable "bi" is added
    Then the snapshot either holds the syllable with its registry facts or holds 3 assets
    And "sw" should have 1 snapshot

  Scenario: A failure while storing the items leaves no snapshot
    Given the snapshot items fail to store
    When I try to create a snapshot of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    Then the create should have failed
    And "sw" should have 0 snapshots
    Given the snapshot items store again
    When I create a snapshot of "sw" at "2026-11-06T09:30:00Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-06.1" and it should be new

  # A Publish reads the library before it writes its files and keeps the snapshot with its revision (Git Issue #58).
  Scenario: What was captured is stored only when it is kept, as it was when captured
    When I capture the library of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    Then "sw" should have 0 snapshots
    When I rename the syllable "ba" to "be"
    And I keep what was captured
    Then the snapshot id should be "sw-2026-11-06.1" and it should be new
    And the snapshot should hold 3 assets, of day "2026-11-06" and number 1, created by "ed@example.org"
    And the snapshot "sw-2026-11-06.1" should still hold the text "ba" for the syllable key "sw.syllable.ba"

  Scenario: Keeping what the latest snapshot already holds stores nothing
    When I capture the library of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I create a snapshot of "sw" at "2026-11-06T09:01:00Z" by "other@example.org"
    And I keep what was captured
    Then the snapshot id should be "sw-2026-11-06.1" and it should be unchanged
    And "sw" should have 1 snapshot

  # The day and number say when a snapshot was stored; which one is the latest is when its library was read.
  Scenario: A newer library stored by hand meanwhile stays the latest
    When I capture the library of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I rename the syllable "ba" to "be"
    And I create a snapshot of "sw" at "2026-11-06T09:01:00Z" by "other@example.org"
    And I keep what was captured
    Then the snapshot id should be "sw-2026-11-06.2" and it should be new
    And the latest snapshot of "sw" should be "sw-2026-11-06.1"
    And the snapshots of "sw" newest first should be "sw-2026-11-06.1, sw-2026-11-06.2" with a total of 2
    When I create a snapshot of "sw" at "2026-11-06T09:02:00Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-06.1" and it should be unchanged
    When I rename the syllable "bu" to "bo"
    And I create a snapshot of "sw" at "2026-11-06T09:03:00Z" by "ed@example.org"
    Then the snapshot id should be "sw-2026-11-06.3" and it should be new
    And the latest snapshot of "sw" should be "sw-2026-11-06.3"

  Scenario: A unit that fails after keeping a snapshot leaves none
    When I capture the library of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I keep what was captured in a unit that fails afterwards
    Then "sw" should have 0 snapshots

  Scenario: A snapshot that fails to store undoes itself alone, and its unit goes on
    When I capture the library of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I keep what was captured in a unit where the first try fails and the second does not
    Then the snapshot id should be "sw-2026-11-06.1" and it should be new
    And "sw" should have 1 snapshot

  # On Postgres the insert itself is refused, which would abort the whole transaction without the snapshot's savepoint.
  Scenario: A snapshot with the same asset twice is refused by the store, undoes itself alone, and its unit goes on
    When I capture the library of "sw" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I keep what was captured in a unit after a try with one asset twice, which is refused
    Then the snapshot id should be "sw-2026-11-06.1" and it should be new
    And the snapshot should hold 3 assets, of day "2026-11-06" and number 1, created by "ed@example.org"
    And "sw" should have 1 snapshot

  Scenario: What was captured of an unknown language is refused
    When I capture the library of "zz" at "2026-11-06T09:00:00Z" by "ed@example.org"
    And I keep what was captured
    Then the snapshot should be refused as "no-language"
