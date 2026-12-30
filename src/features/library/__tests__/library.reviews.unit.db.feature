Feature: Reviews stored in a unit of work on Postgres (Git Issue #62; Postgres only)
  Another write can commit with a review: everything is read and checked before the unit opens, and the review's insert
  uses the unit's own connection, so units never wait for a connection another one of them holds.

  Scenario: More units at once than the pool has connections all finish
    Given an app with a pool of 4 connections and the word "w1"
    When 12 reviews of "w1" are prepared, and each is stored in a unit of its own, at the same time
    Then "w1" should have 12 entries
