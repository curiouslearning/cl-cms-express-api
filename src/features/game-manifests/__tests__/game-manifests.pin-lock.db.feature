Feature: A pin and the delete of its version wait for each other (#121 review, Postgres only)
  Manifest writes lock the versions they newly pin (FOR KEY SHARE) and a version's delete locks its row (FOR UPDATE)
  before it reads the pins, in one transaction each. The other side is held open by hand at the point that matters,
  so each scenario gives the same answer on every run, and fails on every run if its lock is missing. The
  repositories are wired as the app wires them (src/shared/data/repositories.ts). The French language manifest pins
  version 2 of "ftm" in French; "c0000000-0000-4000-8000-000000000005" is version 1.

  Background:
    Given a fresh database with a French language manifest pinning "c0000000-0000-4000-8000-000000000006"

  Scenario: A pin written while a delete holds its version waits, then is refused, and stores nothing
    Given a delete has locked "c0000000-0000-4000-8000-000000000005" and not yet finished
    When the manifest's "ftm" game is pinned to "c0000000-0000-4000-8000-000000000005"
    And the held delete removes the version and commits
    Then the pin should be refused with "UNKNOWN_VERSION"
    And the manifest's "ftm" game should still pin "c0000000-0000-4000-8000-000000000006"

  Scenario: A delete while a pin of its version is not yet committed waits, then keeps the version
    Given a manifest write has pinned "c0000000-0000-4000-8000-000000000005" and not yet committed
    When the versions "c0000000-0000-4000-8000-000000000005" are deleted unless pinned
    And the held manifest write commits
    Then the delete should have kept "c0000000-0000-4000-8000-000000000005" as pinned and deleted nothing
    And the version "c0000000-0000-4000-8000-000000000005" should still exist

  Scenario: A pin of a version deleted before it is refused
    Given the version "c0000000-0000-4000-8000-000000000005" is deleted unless pinned
    When the manifest's "ftm" game is pinned to "c0000000-0000-4000-8000-000000000005"
    Then the pin should be refused with "UNKNOWN_VERSION"

  Scenario: A write that keeps a pin whose version is already gone is not refused
    Given the version "c0000000-0000-4000-8000-000000000006" is gone without the pin check
    When the manifest's "ftm" game is switched off
    Then the manifest's "ftm" game should still pin "c0000000-0000-4000-8000-000000000006"
