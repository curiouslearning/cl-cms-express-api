Feature: Pending pack deletions repository contract (spec 035, CLT-213)
  Every PendingPackDeletionsRepository implementation (the mock and Postgres) behaves the same. A deleted version is
  pending while its public files are not all deleted. Times are on 2026-11-25 (UTC).

  Background:
    Given an empty pending pack deletions repository

  Scenario: Deletions are listed oldest first, then by id
    When "item-b" is recorded as deleted by "editor@curiouslearning.org" at 10:00
    And "item-a" is recorded as deleted by "admin@curiouslearning.org" at 10:00
    And "item-c" is recorded as deleted by "editor@curiouslearning.org" at 09:00
    Then the pending deletions should be "item-c, item-a, item-b"
    And "item-a" should be pending as deleted by "admin@curiouslearning.org" at 10:00

  Scenario: Recording an id twice keeps the first record
    When "item-a" is recorded as deleted by "editor@curiouslearning.org" at 10:00
    And "item-a" is recorded as deleted by "admin@curiouslearning.org" at 11:00
    Then the pending deletions should be "item-a"
    And "item-a" should be pending as deleted by "editor@curiouslearning.org" at 10:00

  Scenario: Removing forgets the given ids and counts those that were pending
    When "item-a" is recorded as deleted by "editor@curiouslearning.org" at 10:00
    And "item-b" is recorded as deleted by "editor@curiouslearning.org" at 10:05
    And I remove the pending deletions "item-a, item-a, item-z"
    Then 1 pending deletion should have been removed
    And the pending deletions should be "item-b"
    When I remove the pending deletions ""
    Then 0 pending deletions should have been removed

  Scenario: Returned records are copies
    When "item-a" is recorded as deleted by "editor@curiouslearning.org" at 10:00
    And I change the "deletedBy" of a returned record
    Then "item-a" should be pending as deleted by "editor@curiouslearning.org" at 10:00
