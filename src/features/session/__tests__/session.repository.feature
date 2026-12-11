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

  Scenario: A session keeps the signed-in user's name and picture (spec 012)
    When I store the session "s-1" for "editor@curiouslearning.org" named "Ed Itor" with the picture "https://lh3.googleusercontent.com/a/ed"
    Then the session "s-1" should have the name "Ed Itor" and the picture "https://lh3.googleusercontent.com/a/ed"

  Scenario: A session without a profile has no name or picture
    When I store the session "s-1" for "editor@curiouslearning.org" created at "2026-10-13T00:00:00.000Z"
    Then the session "s-1" should have no name and no picture

  Scenario: Deleting every session of an email, whatever its case, and no other (CLT-185)
    When I store the session "s-1" for "editor@curiouslearning.org" created at "2026-10-13T00:00:00.000Z"
    And I store the session "s-2" for "editor@curiouslearning.org" created at "2026-10-13T00:00:01.000Z"
    And I store the session "s-3" for "admin@curiouslearning.org" created at "2026-10-13T00:00:02.000Z"
    And I delete every session of "Editor@CuriousLearning.org"
    Then the session "s-1" should not exist
    And the session "s-2" should not exist
    And the session "s-3" should belong to "admin@curiouslearning.org" and be created at "2026-10-13T00:00:02.000Z"

  Scenario: A session keeps its end, and a session without one reads back null (spec 070)
    When I store the session "s-1" for "editor@curiouslearning.org" ending at "2026-12-25T00:00:00.000Z"
    And I store the session "s-2" for "editor@curiouslearning.org" created at "2026-10-13T00:00:00.000Z"
    Then the session "s-1" should end at "2026-12-25T00:00:00.000Z"
    And the session "s-2" should have no stored end

  Scenario: Moving a session's end changes only that session, and never brings back a deleted one (spec 070)
    When I store the session "s-1" for "editor@curiouslearning.org" ending at "2026-12-25T00:00:00.000Z"
    And I move the end of the session "s-1" to "2027-01-08T00:00:00.000Z"
    Then the move should report true
    And the session "s-1" should end at "2027-01-08T00:00:00.000Z"
    When I delete the session "s-1"
    And I move the end of the session "s-1" to "2027-01-09T00:00:00.000Z"
    Then the move should report false
    And the session "s-1" should not exist
