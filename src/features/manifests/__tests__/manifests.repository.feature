Feature: Manifests repository contract
  Every ManifestsRepository implementation (the mock and Postgres) behaves the same, starting from the fixtures.

  Background:
    Given a manifests repository seeded with the fixtures

  Scenario: Manifests are listed by type, then by name, comparing names the way people read them
    When I insert the "other" manifest "z-1" named "Zeta"
    And I insert the "other" manifest "b-1" named "beta"
    Then the manifest names should be "English, Spanish, all-development, beta, West Africa pilot, Zeta"

  Scenario: Manifests with the same type and name keep their insertion order, also when one is replaced
    When I insert the "other" manifest "dup-2" named "Dup"
    And I insert the "other" manifest "dup-1" named "Dup"
    And I insert the "other" manifest "dup-2" named "Dup"
    Then the "other" manifest ids named "Dup" should be "dup-2, dup-1"
    And there should be 6 manifests

  Scenario: A manifest and its entries come back exactly as stored
    When I insert the "language" manifest "m-entries" named "French" with entries:
      """
      [
        { "engineSlug": "ftm", "bookSlug": "", "langCode": "fr", "channel": "development", "pinnedVersion": 2, "title": null, "userType": null, "cacheable": false },
        { "engineSlug": "crwp", "bookSlug": "the-cat", "langCode": "fr", "channel": "production", "pinnedVersion": null, "title": "Le Chat", "userType": "child", "cacheable": true }
      ]
      """
    Then the manifest "m-entries" should be exactly what was inserted
    And the manifest "m-entries" entries should serialise exactly as inserted

  Scenario: Finding manifests
    Then the manifest "a0000000-0000-4000-8000-000000000003" should be named "Spanish"
    And the manifest "nope" should not exist

  Scenario: Updating a manifest
    When I disable the manifest "a0000000-0000-4000-8000-000000000002" at "2026-10-13T01:02:03.456Z"
    Then the update should return the manifest "a0000000-0000-4000-8000-000000000002" disabled at "2026-10-13T01:02:03.456Z"
    And the manifest "a0000000-0000-4000-8000-000000000002" should still be named "English" with 2 entries
    When I replace the entries of "a0000000-0000-4000-8000-000000000002" with one entry for "ftm" and "en"
    Then the manifest "a0000000-0000-4000-8000-000000000002" should have 1 entry
    When I update the manifest "a0000000-0000-4000-8000-000000000002" with nothing
    Then the update should return the manifest "a0000000-0000-4000-8000-000000000002" disabled at "2026-10-13T01:02:03.456Z"
    When I disable the manifest "nope" at "2026-10-13T00:00:00.000Z"
    Then the update should return nothing

  Scenario: Inserting an existing id replaces that manifest
    When I insert the "other" manifest "a0000000-0000-4000-8000-000000000004" named "Renamed pilot"
    Then the manifest "a0000000-0000-4000-8000-000000000004" should be named "Renamed pilot"
    And there should be 4 manifests

  Scenario: Deleting a manifest
    When I delete the manifest "a0000000-0000-4000-8000-000000000004"
    Then the delete should report true
    And there should be 3 manifests
    When I delete the manifest "a0000000-0000-4000-8000-000000000004"
    Then the delete should report false
