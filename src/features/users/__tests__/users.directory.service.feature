Feature: The allowlist directory and the usersById port (spec 037-user-ids)
  Every credential reads the allowlist through the directory, which leaves deactivated users out; features that hold
  user ids read them through usersById, which still answers removed users.

  Background:
    Given a directory over the fixture users, with "editor@curiouslearning.org" deactivated

  Scenario: Only active users are on the allowlist
    Then finding "admin@curiouslearning.org" on the allowlist should answer the id "b1000000-0000-4000-8000-000000000001"
    And finding "Admin@CuriousLearning.org" on the allowlist should answer the id "b1000000-0000-4000-8000-000000000001"
    And finding "editor@curiouslearning.org" on the allowlist should answer nothing
    And finding "nobody@example.org" on the allowlist should answer nothing
    And the allowlist should list "admin@curiouslearning.org, contributor@curiouslearning.org"

  Scenario: usersById answers every known id, removed or not, once, by email
    When usersById is asked for "b1000000-0000-4000-8000-000000000002, b1000000-0000-4000-8000-000000000001, ffffffff-0000-4000-8000-000000000000, b1000000-0000-4000-8000-000000000002"
    Then it should answer:
      | id                                   | email                      | active |
      | b1000000-0000-4000-8000-000000000001 | admin@curiouslearning.org  | true   |
      | b1000000-0000-4000-8000-000000000002 | editor@curiouslearning.org | false  |
    When usersById is asked for no ids
    Then it should answer nothing
