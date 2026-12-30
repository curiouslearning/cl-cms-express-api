Feature: Revisions repository contract
  Every RevisionsRepository implementation (the in-memory mock and Postgres) behaves the same (spec 032, CLT-209).
  Times are on 2026-11-20 (UTC).

  Scenario: The first publish gets number 1
    Given a revisions repository holding no revision
    When a publish by "editor@curiouslearning.org" to "memory" starts at 09:30 with stale before 09:20
    Then it should have started as revision 1
    And revision 1 should be "running" by "editor@curiouslearning.org" to "memory", started at 09:30 and not finished
    And revision 1 should have no files, no summary, no warnings and no error
    And revision 1 should not be a rollback

  Scenario: The next number counts failed revisions too
    Given a revisions repository holding:
      | number | state     | startedAt |
      | 1      | published | 09:00     |
      | 2      | failed    | 09:10     |
    When a publish by "editor@curiouslearning.org" to "memory" starts at 09:30 with stale before 09:20
    Then it should have started as revision 3

  Scenario: A running publish blocks a new one
    Given a revisions repository holding:
      | number | state   | startedAt | startedBy                 |
      | 3      | running | 09:25     | admin@curiouslearning.org |
    When a publish by "editor@curiouslearning.org" to "memory" starts at 09:30 with stale before 09:20
    Then it should not have started because revision 3 by "admin@curiouslearning.org" started at 09:25 is running
    And the repository should hold the revisions "3"

  Scenario: A running publish older than the stale limit is failed and does not block
    Given a revisions repository holding:
      | number | state   | startedAt |
      | 3      | running | 09:05     |
    When a publish by "editor@curiouslearning.org" to "memory" starts at 09:30 with stale before 09:20
    Then it should have started as revision 4
    And revision 3 should be "failed" with the error "PUBLISH_TIMED_OUT", finished at 09:30

  Scenario: Two publishes starting at once: exactly one starts
    Given a revisions repository holding no revision
    When two publishes start at once at 09:30 with stale before 09:20
    Then exactly one should have started, as revision 1, and the other should name revision 1 as running
    And the repository should hold the revisions "1"

  Scenario: A revision is held only while it is running
    Given a revisions repository holding:
      | number | state     | startedAt |
      | 1      | published | 09:00     |
      | 2      | failed    | 09:10     |
      | 3      | running   | 09:25     |
    Then revision 1 should not be held
    And revision 2 should not be held
    And revision 3 should be held
    And revision 9 should not be held

  Scenario: Finishing records a published revision with its files in order
    Given a revisions repository holding:
      | number | state   | startedAt |
      | 1      | running | 09:25     |
    When revision 1 finishes at 09:31 with two files, 2 languages, 3 apps and a "CDN_PURGE_FAILED" warning
    Then the answer should be revision 1 "published" without files
    And revision 1 should be "published", finished at 09:31, with 2 languages, 3 apps and a "CDN_PURGE_FAILED" warning
    And revision 1 should have the two files in order, with their key order kept
    And revision 1 should record the manifest "m-sw" at version 7 for "sw"
    And revision 1 should record what "es" was made from

  Scenario: A finish in a unit that fails leaves the revision running (Git Issue #58)
    Given a revisions repository holding no revision
    And a publish by "editor@curiouslearning.org" to "memory" starts at 09:30 with stale before 09:20
    When revision 1 finishes at 09:31 in a unit that fails
    Then revision 1 should be "running" by "editor@curiouslearning.org" to "memory", started at 09:30 and not finished

  Scenario: The revision that shipped a pack last is the newest published one that lists it (Git Issue #58)
    Given a revisions repository holding:
      | number | state     | startedAt | packs   |
      | 1      | published | 09:00     | e1 l1   |
      | 2      | published | 09:05     | e1 l2   |
      | 3      | failed    | 09:10     | e1 l3   |
      | 4      | published | 09:15     |         |
    Then the pack "e1" should have been shipped last by revision 2
    And the pack "l1" should have been shipped last by revision 1
    And the pack "l3" should have been shipped last by no revision
    And the pack "l" should have been shipped last by no revision
    And revision 1 should ship the pack "e1"
    And revision 2 should not ship the pack "l1"
    And revision 3 should not ship the pack "l3"

  Scenario: Failing records a failed revision
    Given a revisions repository holding:
      | number | state   | startedAt |
      | 1      | running | 09:25     |
    When revision 1 fails at 09:31 with the error "MISSING_FILES" and two files
    Then the answer should be revision 1 "failed" without files
    And revision 1 should be "failed" with the error "MISSING_FILES", finished at 09:31
    And revision 1 should have the error details and the two files in order, with their key order kept

  Scenario: Finishing or failing a revision that is no longer running leaves it unchanged
    Given a revisions repository holding:
      | number | state   | startedAt |
      | 1      | running | 09:05     |
    And a publish by "editor@curiouslearning.org" to "memory" starts at 09:30 with stale before 09:20
    When revision 1 finishes at 09:31 with two files, 2 languages, 3 apps and a "CDN_PURGE_FAILED" warning
    Then the answer should be none
    When revision 1 fails at 09:31 with the error "MISSING_FILES" and two files
    Then the answer should be none
    And revision 1 should be "failed" with the error "PUBLISH_TIMED_OUT", finished at 09:30
    And revision 1 should have no files, no summary, no warnings and no error details

  Scenario: The live revision is the published one with the highest number
    Given a revisions repository holding:
      | number | state     | startedAt |
      | 1      | published | 09:00     |
      | 3      | published | 09:05     |
      | 4      | failed    | 09:10     |
      | 5      | running   | 09:25     |
    Then the live revision should be 3, without files

  Scenario: No live revision before a publish
    Given a revisions repository holding:
      | number | state   | startedAt |
      | 1      | failed  | 09:00     |
      | 2      | running | 09:25     |
    Then there should be no live revision

  Scenario: The running revision is reported only while it is within the stale limit
    Given a revisions repository holding:
      | number | state   | startedAt |
      | 5      | running | 09:25     |
    Then the running revision since 09:20 should be 5, without files
    And there should be no running revision since 09:26

  Scenario: Records are copies
    Given a revisions repository holding:
      | number | state   | startedAt |
      | 1      | running | 09:25     |
    When revision 1 finishes at 09:31 with two files, 2 languages, 3 apps and a "CDN_PURGE_FAILED" warning
    And I change the files and warnings of revision 1 as read back
    Then revision 1 should have the two files in order, with their key order kept
    And revision 1 should be "published", finished at 09:31, with 2 languages, 3 apps and a "CDN_PURGE_FAILED" warning

  Scenario: The most recent revisions come with their files, highest number first, whatever their state (spec 035)
    Given a revisions repository holding:
      | number | state     | startedAt | files     |
      | 1      | published | 09:00     | two files |
      | 2      | failed    | 09:10     | two files |
      | 3      | published | 09:20     | two files |
    When the 2 most recent revisions are read
    Then they should be the revisions "3, 2", each with the two files in order

  Scenario: No recent revision in an empty table (spec 035)
    Given a revisions repository holding no revision
    When the 10 most recent revisions are read
    Then there should be no recent revision

  Scenario: A rollback records the revision it restores (spec 036)
    Given a revisions repository holding:
      | number | state     | startedAt |
      | 1      | published | 09:00     |
    When a rollback of revision 1 by "editor@curiouslearning.org" to "memory" starts at 09:30 with stale before 09:20
    Then it should have started as revision 2, a rollback of 1
    And revision 2 should be a rollback of 1
    And the live revision should be 1, without files

  Scenario: Revisions are read a page at a time, highest number first, without files (spec 036)
    Given a revisions repository holding:
      | number | state     | startedAt | files     |
      | 1      | published | 09:00     | two files |
      | 2      | failed    | 09:10     | two files |
      | 3      | published | 09:20     | two files |
    When the page of 2 revisions from 0 is read
    Then the page should hold the revisions "3, 2" of 3, without files
    When the page of 2 revisions from 2 is read
    Then the page should hold the revisions "1" of 3, without files
    When the page of 2 revisions from 5 is read
    Then the page should hold no revision of 3

  Scenario: An empty table gives an empty page (spec 036)
    Given a revisions repository holding no revision
    When the page of 50 revisions from 0 is read
    Then the page should hold no revision of 0
