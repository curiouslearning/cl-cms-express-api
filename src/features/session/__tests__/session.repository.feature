Feature: Sessions repository contract
  Every SessionsRepository implementation (the mock and Postgres) behaves the same. Sessions start empty.

  Background:
    Given an empty sessions repository

  Scenario: A session is stored, found and deleted
    When I store the session "s-1" for "editor@curiouslearning.org" created at "2026-10-13T01:02:03.456Z"
    Then the session "s-1" should belong to "editor@curiouslearning.org" and be created at "2026-10-13T01:02:03.456Z"
    And the session "s-2" should not exist
    When I delete the session "s-1"
    Then the delete should report true
    And the session "s-1" should not exist
    When I delete the session "s-1"
    Then the delete should report false

  Scenario: Storing an existing id replaces that session
    When I store the session "s-1" for "editor@curiouslearning.org" created at "2026-10-13T00:00:00.000Z"
    And I store the session "s-1" for "admin@curiouslearning.org" created at "2026-10-13T00:00:01.000Z"
    Then the session "s-1" should belong to "admin@curiouslearning.org" and be created at "2026-10-13T00:00:01.000Z"
