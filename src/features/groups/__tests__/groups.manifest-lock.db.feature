Feature: Giving a manifest and deleting it wait for each other (Git Issue #65, Postgres only)
  A group's write locks the manifest it newly lists (FOR KEY SHARE); a manifest's delete, its own or its language's,
  locks its row before it looks further. The other side is held open by hand at the point that matters, so each
  scenario gives the same answer on every run, and fails on every run if its lock is missing. The repositories are
  wired as the app wires them (src/shared/data/repositories.ts).

  Background:
    Given a fresh database with the pilot manifest "m-1" and the group "g-1"

  Scenario: A manifest given while its delete is not yet finished waits, then is refused, and stores nothing
    Given a delete has locked the manifest "m-1" and not yet finished
    When the manifest "m-1" is given to "g-1"
    Then it should be waiting for the held transaction's lock
    When the held delete removes the manifest and commits
    Then the change should be refused with 404
    And the group "g-1" should list "" at version 1

  Scenario: A delete while the manifest is being given waits, then is told of the group
    Given a write has given the manifest "m-1" to "g-1" and not yet committed
    When the manifest "m-1" is deleted unless a group lists it
    Then it should be waiting for the held transaction's lock
    When the held write commits
    Then the delete should have been told of the groups "pilot-north" and deleted nothing

  Scenario: A language deleted while its manifest is being given waits, then takes the manifest out of the group
    Given a write has given the manifest "m-1" to "g-1" and not yet committed
    When the language "fr" is deleted
    Then it should be waiting for the held transaction's lock
    When the held write commits
    Then the language "fr" and the manifest "m-1" should be gone
    And the group "g-1" should list "" at version 1

  Scenario: A manifest deleted before it is given is refused
    Given the manifest "m-1" is deleted
    When the manifest "m-1" is given to "g-1"
    Then the change should be refused with 404
    And the group "g-1" should list "" at version 1
