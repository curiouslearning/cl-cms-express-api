Feature: Upload fencing
  A stale-claim takeover (after 15 minutes) hands an Idempotency-Key to a retry. From then on the original
  request must change nothing: no settings, no files, no item.

  Background:
    Given an upload service with a claims store that can be taken over

  Scenario Outline: A taken-over upload changes no engine or book settings
    Given "editor@curiouslearning.org" has begun an upload with the key "slow-1"
    And the claim will be taken over at fence check <check>
    When the <kind> upload for "<engine>" "<book>" renames it to "Renamed"
    Then the upload should be refused because its claim was taken over
    And the <kind> title of "<engine>" "<book>" should still be "<title>"

    Examples:
      | check | kind   | engine | book    | title            |
      | 1     | engine | ftm    |         | Feed The Monster |
      | 2     | engine | ftm    |         | Feed The Monster |
      | 3     | engine | ftm    |         | Feed The Monster |
      | 1     | core   | crwp   | the-cat | The Cat          |
      | 2     | core   | crwp   | the-cat | The Cat          |
      | 3     | core   | crwp   | the-cat | The Cat          |

  Scenario Outline: An upload whose file cannot be stored changes no settings
    Given "editor@curiouslearning.org" has begun an upload with the key "broken-store"
    And the object store fails to write
    When the <kind> upload for "<engine>" "<book>" renames it to "Renamed"
    Then the upload should have failed
    And the <kind> title of "<engine>" "<book>" should still be "<title>"

    Examples:
      | kind   | engine | book    | title            |
      | engine | ftm    |         | Feed The Monster |
      | core   | crwp   | the-cat | The Cat          |

  Scenario: A first engine upload whose file cannot be stored creates no engine
    Given "editor@curiouslearning.org" has begun an upload with the key "broken-first"
    And the object store fails to write
    When the first engine upload for "letter-trace" runs
    Then the upload should have failed
    And the engine "letter-trace" should still be uninitialized

  Scenario: A takeover before the first blob write stores no file
    Given "editor@curiouslearning.org" has begun an upload with the key "slow-2"
    And the claim will be taken over at fence check 2
    When the language pack upload for "ftm" "fr" runs
    Then the upload should be refused because its claim was taken over
    And no file should have been written
    And there should still be 2 "ftm" "fr" language packs

  Scenario: A takeover before the insert stores no item and removes its files
    Given "editor@curiouslearning.org" has begun an upload with the key "slow-3"
    And the claim will be taken over at fence check 3
    When the language pack upload for "ftm" "fr" runs
    Then the upload should be refused because its claim was taken over
    And the files it wrote should have been removed
    And there should still be 2 "ftm" "fr" language packs

  Scenario: A completion by a former owner is ignored
    Given a claims store where "first" claimed "K" at "2026-10-02T08:00:00.000Z"
    And "second" took "K" over at "2026-10-02T08:16:00.000Z"
    When "first" completes "K"
    Then the completion should be refused
    And "second" should still hold "K"
