Feature: Upload claims repository contract
  Every UploadClaimsRepository implementation (the mock and Postgres) behaves the same. An idempotency key is
  claimed by one upload attempt, completed by it, or released; a pending claim older than 15 minutes is abandoned.
  Times are minutes after 2026-10-13T00:00:00.000Z.

  Background:
    Given an empty upload claims repository

  Scenario: The first request claims a key; others see it pending
    When "req-1" claims "key-a" at minute 0
    Then the claim should be "claimed"
    When "req-2" claims "key-a" at minute 1
    Then the claim should be "pending"
    And "req-1" should hold "key-a"
    And "req-2" should not hold "key-a"

  Scenario: Only the holder completes a claim, once; later requests replay it
    Given "req-1" claimed "key-a" at minute 0
    When "req-2" completes "key-a" with item "item-x" and fingerprint "fp-x"
    Then the completion should report false
    When "req-1" completes "key-a" with item "item-1" and fingerprint "fp-1"
    Then the completion should report true
    When "req-1" completes "key-a" with item "item-2" and fingerprint "fp-2"
    Then the completion should report false
    And "req-1" should not hold "key-a"
    When "req-3" claims "key-a" at minute 2
    Then the claim should be done for item "item-1" with fingerprint "fp-1"

  Scenario: A pending claim is taken over once it is 15 minutes old, and the old holder loses it
    Given "req-1" claimed "key-a" at minute 0
    When "req-2" claims "key-a" at minute 14.99
    Then the claim should be "pending"
    When "req-2" claims "key-a" at minute 15
    Then the claim should be "claimed"
    And "req-2" should hold "key-a"
    And "req-1" should not hold "key-a"
    When "req-1" completes "key-a" with item "item-1" and fingerprint "fp-1"
    Then the completion should report false
    When "req-1" releases "key-a"
    Then "req-2" should hold "key-a"

  Scenario: A completed claim is never taken over
    Given "req-1" claimed "key-a" at minute 0
    And "req-1" completed "key-a" with item "item-1" and fingerprint "fp-1"
    When "req-2" claims "key-a" at minute 1440
    Then the claim should be done for item "item-1" with fingerprint "fp-1"

  Scenario: Releasing frees a pending claim, only for its holder, and never a completed one
    Given "req-1" claimed "key-a" at minute 0
    When "req-2" releases "key-a"
    Then "req-1" should hold "key-a"
    When "req-1" releases "key-a"
    Then "req-1" should not hold "key-a"
    When "req-2" claims "key-a" at minute 1
    Then the claim should be "claimed"
    Given "req-2" completed "key-a" with item "item-2" and fingerprint "fp-2"
    When "req-2" releases "key-a"
    And "req-3" claims "key-a" at minute 2
    Then the claim should be done for item "item-2" with fingerprint "fp-2"

  Scenario: Two simultaneous claims of one key: exactly one is claimed
    When "req-1" and "req-2" claim "key-race" at the same time
    Then exactly one claim should be "claimed" and the other "pending"

  Scenario: A key may hold any character, as the upload service scopes keys with a NUL separator
    When "req-1" claims the key "busy-1" scoped to "contributor@curiouslearning.org" at minute 0
    Then the claim should be "claimed"
    When "req-2" claims the key "busy-1" scoped to "contributor@curiouslearning.org" at minute 1
    Then the claim should be "pending"
    When "req-3" claims the literal key "contributor@curiouslearning.org\0busy-1" at minute 1
    Then the claim should be "claimed"
