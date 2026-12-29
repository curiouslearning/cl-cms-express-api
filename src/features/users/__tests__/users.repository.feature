Feature: Users (allowlist) repository contract
  Every UsersRepository implementation (the mock and Postgres) behaves the same, starting from the fixtures.

  Background:
    Given a users repository seeded with the fixtures

  Scenario: The allowlist is listed by email, and lookups ignore case
    Then the allowlisted emails should be "admin@curiouslearning.org, contributor@curiouslearning.org, editor@curiouslearning.org"
    And looking up "ADMIN@CuriousLearning.org" should find the role "admin"
    And looking up "nobody@example.org" should find nothing

  Scenario: Every user has its own stable id and starts active (CLT-185)
    Then "admin@curiouslearning.org" should have the id "b1000000-0000-4000-8000-000000000001"
    And "editor@curiouslearning.org" should have the id "b1000000-0000-4000-8000-000000000002"
    And "contributor@curiouslearning.org" should have the id "b1000000-0000-4000-8000-000000000003"
    And no user should be deactivated
    When I allowlist "new@example.org" with the id "b1000000-0000-4000-8000-0000000000aa"
    Then "new@example.org" should have the id "b1000000-0000-4000-8000-0000000000aa"
    And no user should be deactivated

  Scenario: A new email with an id already in use is refused (CLT-185)
    When I allowlist "new@example.org" with the id "b1000000-0000-4000-8000-000000000002"
    Then the insert should be refused
    And looking up "new@example.org" should find nothing

  Scenario: A new email is allowlisted with its exact creation time
    When I allowlist "new@example.org" as "contributor" at "2026-10-13T01:02:03.456Z"
    Then the insert should return "new@example.org"
    And "new@example.org" should have been added at "2026-10-13T01:02:03.456Z"

  Scenario: An allowlisted email is refused and kept
    When I allowlist "editor@curiouslearning.org" as "admin" at "2026-10-13T00:00:00.000Z"
    Then the insert should be refused
    And looking up "editor@curiouslearning.org" should find the role "user"

  Scenario: Two simultaneous inserts of one email: exactly one wins
    When two requests allowlist "race@example.org" at the same time
    Then exactly one insert should succeed

  Scenario: A reviewer's languages are kept in order, an empty list stays a list, and staff have none (Git Issue #61)
    Then the stored review languages of "editor@curiouslearning.org" should be null
    When I change "editor@curiouslearning.org" to the role "asset-reviewer" with the review languages ["fr", "es"]
    Then the stored review languages of "editor@curiouslearning.org" should be ["fr", "es"]
    When I change "editor@curiouslearning.org" to the role "game-reviewer" with the review languages []
    Then the stored review languages of "editor@curiouslearning.org" should be []
    When I change "editor@curiouslearning.org" to the role "user" with the review languages null
    Then the stored review languages of "editor@curiouslearning.org" should be null

  Scenario: A change answers the person as they were and as they are (Git Issue #178)
    When I change "editor@curiouslearning.org" to the role "asset-reviewer" with the review languages ["fr"]
    Then the update should have replaced the role "user" and the review languages null
    When I change "editor@curiouslearning.org" to the role "game-reviewer" with the review languages ["fr", "es"]
    Then the update should have replaced the role "asset-reviewer" and the review languages ["fr"]
    When I update "editor@curiouslearning.org" with nothing
    Then the update should have replaced the role "game-reviewer" and the review languages ["fr", "es"]

  Scenario: Two changes at the same time: one replaces what the other wrote (Git Issue #178)
    When two requests make "editor@curiouslearning.org" an "asset-reviewer" and a "contributor" at the same time
    Then one change should have replaced the role "user" and the other what the first one wrote

  Scenario: A change decided on a role is refused once the role is another (Git Issue #61)
    When I change the role of "editor@curiouslearning.org" to "asset-reviewer" expecting the role "contributor"
    Then the update should return nothing
    And looking up "editor@curiouslearning.org" should find the role "user"
    When I update "editor@curiouslearning.org" with nothing expecting the role "contributor"
    Then the update should return nothing
    When I change the role of "editor@curiouslearning.org" to "asset-reviewer" expecting the role "user"
    Then the update should return "editor@curiouslearning.org" with the role "asset-reviewer"

  Scenario: Two changes decided on the same role: exactly one is written (Git Issue #61)
    When two requests change "editor@curiouslearning.org" from "user" at the same time
    Then exactly one change should succeed

  Scenario: A change decided on a reviewer's languages is refused once they are others (Git Issue #61)
    Given I change "editor@curiouslearning.org" to the role "asset-reviewer" with the review languages ["fr", "es"]
    When I give "editor@curiouslearning.org" the review languages ["fr", "es", "de"] expecting ["fr"]
    Then the update should return nothing
    When I give "editor@curiouslearning.org" the review languages ["fr", "es", "de"] expecting []
    Then the update should return nothing
    And the stored review languages of "editor@curiouslearning.org" should be ["fr", "es"]
    When I give "editor@curiouslearning.org" the review languages ["de"] expecting ["es", "fr"]
    Then the stored review languages of "editor@curiouslearning.org" should be ["de"]
    When I give "contributor@curiouslearning.org" the review languages null expecting []
    Then the update should return "contributor@curiouslearning.org" with the role "contributor"

  Scenario: Two changes decided on the same languages: exactly one is written (Git Issue #61)
    Given I change "editor@curiouslearning.org" to the role "asset-reviewer" with the review languages ["fr", "es"]
    When two requests change the review languages of "editor@curiouslearning.org" from ["fr", "es"] at the same time
    Then exactly one change should succeed

  Scenario: A deleted language is taken from every reviewer, and only it (Git Issue #61)
    Given I change "editor@curiouslearning.org" to the role "asset-reviewer" with the review languages ["fr", "es", "de"]
    And I change "contributor@curiouslearning.org" to the role "game-reviewer" with the review languages ["es"]
    When the language "es" is taken from every reviewer
    Then it should have been taken from "contributor@curiouslearning.org, editor@curiouslearning.org"
    Then the stored review languages of "editor@curiouslearning.org" should be ["fr", "de"]
    And the stored review languages of "contributor@curiouslearning.org" should be []
    And the stored review languages of "admin@curiouslearning.org" should be null

  Scenario: A language is taken from nobody when no active reviewer covers it (review of #178)
    Given I change "editor@curiouslearning.org" to the role "asset-reviewer" with the review languages ["fr", "es"]
    When the language "de" is taken from every reviewer
    Then it should have been taken from ""
    When I deactivate "editor@curiouslearning.org" at "2026-12-02T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    And the language "es" is taken from every reviewer
    Then it should have been taken from ""
    And the stored review languages of "editor@curiouslearning.org" should be ["fr"]

  Scenario: What is stored does not follow the caller's own list (Git Issue #61)
    When I change "editor@curiouslearning.org" to an asset reviewer of ["fr"] and then add "es" to my list
    Then the stored review languages of "editor@curiouslearning.org" should be ["fr"]

  Scenario: Updating a user, whatever the case of the email
    When I change the role of "Editor@CuriousLearning.org" to "admin"
    Then the update should return "editor@curiouslearning.org" with the role "admin"
    When I update "editor@curiouslearning.org" with nothing
    Then the update should return "editor@curiouslearning.org" with the role "admin"
    When I change the role of "nobody@example.org" to "admin"
    Then the update should return nothing

  Scenario: Auto-add targets are reassigned when a manifest goes away
    When I reassign the auto-add target "a0000000-0000-4000-8000-000000000004" to "a0000000-0000-4000-8000-000000000001"
    Then "contributor@curiouslearning.org" should auto-add to "a0000000-0000-4000-8000-000000000001"
    When I reassign the auto-add target "a0000000-0000-4000-8000-000000000001" to nothing
    Then "contributor@curiouslearning.org" should auto-add to nothing
    And "admin@curiouslearning.org" should auto-add to nothing

  Scenario: A manifest going away and changes of its users at the same time all succeed (Git Issue #61)
    Given 200 users and then an admin auto-add to "a0000000-0000-4000-8000-000000000004"
    When that target is reassigned while users are changed, 20 times
    Then every change should have succeeded and every user should have the last target

  Scenario: Users are found by id, in any state, by email; unknown ids are left out (CLT-185)
    When I deactivate "editor@curiouslearning.org" at "2026-12-02T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    And I look up the ids "b1000000-0000-4000-8000-000000000002, ffffffff-0000-4000-8000-000000000000, b1000000-0000-4000-8000-000000000001, b1000000-0000-4000-8000-000000000002"
    Then the users found should be "admin@curiouslearning.org, editor@curiouslearning.org"
    When I look up no ids
    Then the users found should be ""

  Scenario: A deactivation answers the access the person had (review of #178)
    Given I change "editor@curiouslearning.org" to the role "asset-reviewer" with the review languages ["fr"]
    When I deactivate "editor@curiouslearning.org" at "2026-12-02T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    Then the deactivation should return the role "asset-reviewer" and the review languages ["fr"]

  Scenario: Deactivating a user keeps the row and its id, and records when and by whom (CLT-185)
    When I deactivate "EDITOR@curiouslearning.org" at "2026-12-02T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    Then the deactivation should return "editor@curiouslearning.org" deactivated at "2026-12-02T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    And "editor@curiouslearning.org" should have the id "b1000000-0000-4000-8000-000000000002"
    And "editor@curiouslearning.org" should be deactivated at "2026-12-02T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    And the allowlisted emails should be "admin@curiouslearning.org, contributor@curiouslearning.org, editor@curiouslearning.org"
    When I deactivate "editor@curiouslearning.org" at "2026-12-02T11:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    Then the deactivation should return nothing
    And "editor@curiouslearning.org" should be deactivated at "2026-12-02T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    When I deactivate "nobody@example.org" at "2026-12-02T11:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    Then the deactivation should return nothing

  Scenario: A deactivated user is not updated, and their email is not inserted again (CLT-185)
    Given "editor@curiouslearning.org" is deactivated
    When I change the role of "editor@curiouslearning.org" to "admin"
    Then the update should return nothing
    When I update "editor@curiouslearning.org" with nothing
    Then the update should return nothing
    And looking up "editor@curiouslearning.org" should find the role "user"
    When I allowlist "editor@curiouslearning.org" as "admin" at "2026-12-02T12:00:00.000Z"
    Then the insert should be refused

  Scenario: Reactivating a deactivated user restores the entry on the same row and id (CLT-185)
    Given "editor@curiouslearning.org" is deactivated
    When I reactivate "Editor@CuriousLearning.org" as "contributor" added by "admin@curiouslearning.org" at "2026-12-02T12:00:00.000Z"
    Then the reactivation should return "editor@curiouslearning.org" with the role "contributor"
    And "editor@curiouslearning.org" should have the id "b1000000-0000-4000-8000-000000000002"
    And no user should be deactivated
    And "editor@curiouslearning.org" should have been added at "2026-12-02T12:00:00.000Z"
    When I reactivate "editor@curiouslearning.org" as "admin" added by "admin@curiouslearning.org" at "2026-12-02T13:00:00.000Z"
    Then the reactivation should return nothing
    And looking up "editor@curiouslearning.org" should find the role "contributor"
    When I reactivate "nobody@example.org" as "admin" added by "admin@curiouslearning.org" at "2026-12-02T13:00:00.000Z"
    Then the reactivation should return nothing

  Scenario: Two simultaneous deactivations of one user: exactly one wins (CLT-185)
    When two requests deactivate "editor@curiouslearning.org" at the same time
    Then exactly one write should succeed

  Scenario: Two simultaneous reactivations of one user: exactly one wins (CLT-185)
    Given "editor@curiouslearning.org" is deactivated
    When two requests reactivate "editor@curiouslearning.org" at the same time
    Then exactly one write should succeed

  Scenario: The last active admin is neither demoted nor removed (Git Issue #61)
    When "admin@curiouslearning.org" demotes "admin@curiouslearning.org"
    Then it should be refused for the sake of the admins
    When "admin@curiouslearning.org" removes "ADMIN@curiouslearning.org"
    Then it should be refused for the sake of the admins
    And looking up "admin@curiouslearning.org" should find the role "admin"
    And no user should be deactivated

  Scenario: Someone who is no longer an admin changes and removes nobody (Git Issue #61)
    Given I allowlist "second@example.org" as "admin" at "2026-12-28T00:00:00.000Z"
    When "admin@curiouslearning.org" demotes "second@example.org"
    Then "second@example.org" should be written
    When "second@example.org" demotes "contributor@curiouslearning.org"
    Then it should be refused for the sake of the admins
    When "second@example.org" removes "editor@curiouslearning.org"
    Then it should be refused for the sake of the admins
    And looking up "contributor@curiouslearning.org" should find the role "contributor"
    And no user should be deactivated
    When "admin@curiouslearning.org" removes "second@example.org"
    Then "second@example.org" should be written

  Scenario: Someone who is no longer an admin adds nobody and brings nobody back (Git Issue #61)
    Given I allowlist "second@example.org" as "admin" at "2026-12-28T00:00:00.000Z"
    And "editor@curiouslearning.org" is deactivated
    When "second@example.org" adds "new@example.org"
    Then "new@example.org" should be written
    Given "second@example.org" is deactivated
    When "second@example.org" adds "newer@example.org"
    Then it should be refused for the sake of the admins
    When "second@example.org" brings back "editor@curiouslearning.org"
    Then it should be refused for the sake of the admins
    And the allowlisted emails should be "admin@curiouslearning.org, contributor@curiouslearning.org, editor@curiouslearning.org, new@example.org, second@example.org"
    When "admin@curiouslearning.org" brings back "editor@curiouslearning.org"
    Then "editor@curiouslearning.org" should be written

  Scenario Outline: Two admins who <change> each other at the same time leave one (Git Issue #61)
    When two admins <change> each other at the same time, 20 times
    Then one admin should be left every time

    Examples:
      | change |
      | demote |
      | remove |
