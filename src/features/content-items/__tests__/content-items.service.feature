Feature: Content items service
  Channel rules for uploaded content, independent of HTTP

  Scenario: Promotion stamps who promoted and when, and demotes the previous production version
    Given the clock reads "2026-10-01T09:00:00.000Z"
    When "editor@example.org" promotes the item "c0000000-0000-4000-8000-000000000012"
    Then the promoted item should be in production, promoted by "editor@example.org" at "2026-10-01T09:00:00.000Z"
    And the item "c0000000-0000-4000-8000-000000000003" should be stored as "development" demoted at "2026-10-01T09:00:00.000Z"

  Scenario: Cleanup never deletes a manifest-pinned version
    Given manifests pin "ftm||fr|1" and "crwp|my-family|sw|1"
    When I remove superseded development versions
    Then no items should have been removed

  Scenario: Demoting a language pack cascades to nothing
    When "editor@example.org" demotes the item "c0000000-0000-4000-8000-000000000004"
    Then no dependent items should have been demoted

  Scenario: Every seeded item has a ZIP and every seeded language pack an icon
    When I build the seed blobs
    Then every seeded content item should have a readable ZIP
    And every seeded language pack should have a PNG icon

  Scenario: An abandoned claim can be taken over after 15 minutes
    Given "first" claimed the idempotency key "K" at "2026-10-02T08:00:00.000Z"
    When "second" claims "K" at "2026-10-02T08:10:00.000Z"
    Then the claim should be "pending"
    When "third" claims "K" at "2026-10-02T08:16:00.000Z"
    Then the claim should be "claimed"

  Scenario: An upload whose claim was taken over is fenced off
    Given an upload service whose clock reads "2026-10-02T08:00:00.000Z"
    And "contributor@curiouslearning.org" begins an upload with the key "slow-1"
    And the clock moves to "2026-10-02T08:16:00.000Z"
    And "contributor@curiouslearning.org" begins another upload with the key "slow-1"
    When the first upload finishes storing a language pack
    Then it should be refused because the claim was taken over
    And no new language pack version should exist
    When the second upload finishes storing a language pack
    Then it should be stored as version 3
