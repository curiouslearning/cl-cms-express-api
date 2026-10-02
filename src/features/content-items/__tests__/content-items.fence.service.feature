Feature: Upload fencing
  A stale-claim takeover (after 15 minutes) hands an Idempotency-Key to a retry. From then on the original
  request must change nothing: no settings, no files, no item.

  Background:
    Given an upload service with a claims store that can be taken over

  Scenario Outline: A taken-over upload changes no engine or book settings
    Given "editor@curiouslearning.org" has begun an upload with the key "slow-1"
    And the claim will be taken over at fence check 1
    When the <kind> upload for "<engine>" "<book>" renames it to "Renamed"
    Then the upload should be refused because its claim was taken over
    And the <kind> title of "<engine>" "<book>" should still be "<title>"

    Examples:
      | kind   | engine | book    | title            |
      | engine | ftm    |         | Feed The Monster |
      | core   | crwp   | the-cat | The Cat          |
