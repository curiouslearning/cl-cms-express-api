Feature: The audit log repository contract (Git Issue #63)
  The mock and Postgres store audit entries the same way: append-only, newest first, ties in reverse insertion order.

  Background:
    Given an empty audit log repository

  Scenario: An appended entry reads back as it was stored
    When the entry "e1" is appended: a "rollback" that "failed" at "2026-12-19T10:00:00.000Z"
    Then the page of 50 from 0 should be "e1" of 1
    And the entry "e1" should read back whole

  Scenario: Entries come newest first; entries at the same time, the later-stored first
    When the entry "e1" is appended: a "publish" that "succeeded" at "2026-12-19T10:00:00.000Z"
    And the entry "e2" is appended: a "publish" that "succeeded" at "2026-12-19T12:00:00.000Z"
    And the entry "e3" is appended: a "rollback" that "succeeded" at "2026-12-19T10:00:00.000Z"
    Then the page of 50 from 0 should be "e2, e3, e1" of 3
    And the page of 2 from 1 should be "e3, e1" of 3

  Scenario: A filter by kind and a time range (from inclusive, to exclusive)
    When the entry "e1" is appended: a "publish" that "succeeded" at "2026-12-18T23:59:59.999Z"
    And the entry "e2" is appended: a "publish" that "failed" at "2026-12-19T00:00:00.000Z"
    And the entry "e3" is appended: a "rollback" that "succeeded" at "2026-12-19T12:00:00.000Z"
    And the entry "e4" is appended: a "publish" that "succeeded" at "2026-12-20T00:00:00.000Z"
    Then the "publish" page of 50 from 0 should be "e4, e2, e1" of 3
    And the page from "2026-12-19T00:00:00.000Z" to "2026-12-20T00:00:00.000Z" should be "e3, e2" of 2
    And the "publish" page from "2026-12-19T00:00:00.000Z" to "2026-12-20T00:00:00.000Z" should be "e2" of 1

  Scenario: Appending an id already stored keeps the first entry
    When the entry "e1" is appended: a "publish" that "succeeded" at "2026-12-19T10:00:00.000Z"
    And the entry "e1" is appended: a "rollback" that "failed" at "2026-12-19T11:00:00.000Z"
    Then the page of 50 from 0 should be "e1" of 1
    And the entry "e1" should be a "publish" that "succeeded"
