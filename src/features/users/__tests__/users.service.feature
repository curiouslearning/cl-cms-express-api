Feature: Users service
  Allowlist rules, independent of HTTP

  Scenario: Adding a user records who added them and when
    Given the clock reads "2026-10-01T09:00:00.000Z"
    When "admin@example.org" adds "new@example.org" as a "contributor"
    Then the user should have been added by "admin@example.org" at "2026-10-01T09:00:00.000Z"

  Scenario: Only admins may manage users
    Then an "admin" should be allowed to manage users
    And a "user" should not be allowed to manage users
    And a "contributor" should not be allowed to edit
