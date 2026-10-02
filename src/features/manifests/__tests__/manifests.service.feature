Feature: Manifests service
  Manifest lifecycle rules, independent of HTTP

  Scenario: Creating a manifest assigns an id and timestamps
    Given the clock reads "2026-10-01T09:00:00.000Z"
    And the next generated id is "a0000000-0000-4000-8000-0000000000aa"
    When "editor@example.org" creates the other manifest "Classroom trial"
    Then the manifest should have id "a0000000-0000-4000-8000-0000000000aa"
    And the manifest should have been created and updated at "2026-10-01T09:00:00.000Z" by "editor@example.org"

  Scenario: Deleting a manifest hands its users to the protected default
    When I delete the manifest "a0000000-0000-4000-8000-000000000003"
    Then the deletion hook should receive "a0000000-0000-4000-8000-000000000003" with fallback "a0000000-0000-4000-8000-000000000001"

  Scenario: Pinned versions are reported for cleanup
    When I list pinned versions
    Then the pinned versions should be "ftm||fr|1"

  Scenario: The all-development manifest can be looked up
    When I look up the all-development manifest
    Then its id should be "a0000000-0000-4000-8000-000000000001"

  Scenario: Reconciliation lists exactly the tiles with something in development
    Given the all-development manifest lists only "ftm//en"
    When the all-development manifest is reconciled
    Then the reconciliation should report a change
    And the all-development manifest should list "crwp/my-family/sw, ftm//en, ftm//es, ftm//fr"
    And it should have been updated by "system"

  Scenario: Reconciliation creates the protected manifest when it is missing
    Given there is no all-development manifest
    When the all-development manifest is reconciled
    Then the all-development manifest should list "crwp/my-family/sw, ftm//en, ftm//es, ftm//fr"
    And it should be protected and enabled

  Scenario: Reconciliation does not write when nothing changed
    When the all-development manifest is reconciled
    Then the reconciliation should report no change
