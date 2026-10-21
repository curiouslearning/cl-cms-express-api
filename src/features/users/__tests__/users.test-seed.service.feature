Feature: Test environment admins (MIGRATION.md M23, spec 012)
  When CMS_DEPLOYMENT=test, start-up makes sure the test admins can sign in. It never changes an existing entry.

  Scenario: Both test admins are added when absent
    Given an allowlist without the test admins
    When the test allowlist is ensured at "2026-10-21T00:00:00.000Z"
    Then "miguelc@codev.com" should be an admin added at "2026-10-21T00:00:00.000Z" with the test seed note
    And "miguelc@curiouslearning.org" should be an admin added at "2026-10-21T00:00:00.000Z" with the test seed note
    And the run should report 2 added

  Scenario: An existing entry is left as it is
    Given an allowlist where "miguelc@codev.com" is a "contributor"
    When the test allowlist is ensured at "2026-10-21T00:00:00.000Z"
    Then "miguelc@codev.com" should still be a "contributor"
    And the run should report 1 added

  Scenario: A second run adds nothing
    Given an allowlist without the test admins
    When the test allowlist is ensured at "2026-10-21T00:00:00.000Z"
    And the test allowlist is ensured at "2026-10-22T00:00:00.000Z"
    Then the run should report 0 added
    And "miguelc@codev.com" should be an admin added at "2026-10-21T00:00:00.000Z" with the test seed note
