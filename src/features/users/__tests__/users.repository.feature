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

  Scenario: Updating a user, whatever the case of the email
    When I change the role of "Editor@CuriousLearning.org" to "admin"
    Then the update should return "editor@curiouslearning.org" with the role "admin"
    When I update "editor@curiouslearning.org" with nothing
    Then the update should return "editor@curiouslearning.org" with the role "admin"
    When I change the role of "nobody@example.org" to "admin"
    Then the update should return nothing

  Scenario: Removing a user, whatever the case of the email
    When I remove "CONTRIBUTOR@curiouslearning.org"
    Then the removal should report true
    And the allowlisted emails should be "admin@curiouslearning.org, editor@curiouslearning.org"
    When I remove "contributor@curiouslearning.org"
    Then the removal should report false

  Scenario: Auto-add targets are reassigned when a manifest goes away
    When I reassign the auto-add target "a0000000-0000-4000-8000-000000000004" to "a0000000-0000-4000-8000-000000000001"
    Then "contributor@curiouslearning.org" should auto-add to "a0000000-0000-4000-8000-000000000001"
    When I reassign the auto-add target "a0000000-0000-4000-8000-000000000001" to nothing
    Then "contributor@curiouslearning.org" should auto-add to nothing
    And "admin@curiouslearning.org" should auto-add to nothing
