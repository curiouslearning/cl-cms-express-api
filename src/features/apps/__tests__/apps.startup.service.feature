Feature: Start-up sync rules (spec 017, research R16)
  The start-up sync sweeps orphans first, and never fails the start-up: an app that cannot be synced is logged and
  left as it is, and the others are synced.

  Scenario: Versions and references of contents the previous release deleted are swept
    Given the seeded apps repository
    And the previous release deleted the English starter row
    When the start-up sync runs
    Then the English starter should have no content version left

  Scenario: One app failing does not stop the others, nor the start-up
    Given the seeded apps repository with two legacy apps "Broken" and "Fine", where reading "Broken"'s contents fails
    When the start-up sync runs
    Then the report should name "Broken" as failed and count 2 imported apps
    And the app "Fine" should have an active version
    And a warning should have been logged for "Broken"

  Scenario: An app that fails with a database error is logged by its name and code, not the query's values (Git Issue #149)
    Given the seeded apps repository with two legacy apps "Broken" and "Fine", where reading "Broken"'s contents fails with the query builder's error for "alice@example.org"
    When the start-up sync runs
    Then the report should name "Broken" as failed and count 2 imported apps
    And the warning for "Broken" should name "DrizzleQueryError" and not contain "alice@example.org"

  Scenario: Content whose referenced assets are gone is skipped and the skip is logged without its content
    Given the seeded apps repository where every adoption finds its referenced assets gone
    When the start-up sync runs
    Then the report should count 0 adopted contents
    And a warning should name the skipped content and the number of gone references but none of its data

  Scenario: A legacy app keeps its fetch time on the first version the sync saves for it (Git Issue #73)
    Given the seeded apps repository with a legacy app "Fetched" fetched at "2026-10-01T00:00:00.000Z"
    When the start-up sync runs
    Then the app "Fetched" should have an active version
    And the app "Fetched" should have the fetch time "2026-10-01T00:00:00.000Z"

  Scenario: A legacy version activated again has no fetch time (Git Issue #73)
    Given the seeded apps repository with a legacy app "Fetched" fetched at "2026-10-01T00:00:00.000Z"
    And the start-up sync runs
    And the app "Fetched" has a second version, fetched from its URL and activated
    When revision 1 of the app "Fetched" is activated again
    Then the app "Fetched" should have no fetch time
