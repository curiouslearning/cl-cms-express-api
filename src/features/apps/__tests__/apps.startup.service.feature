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

  Scenario: Content whose referenced assets are gone is skipped and the skip is logged without its content
    Given the seeded apps repository where every adoption finds its referenced assets gone
    When the start-up sync runs
    Then the report should count 0 adopted contents
    And a warning should name the skipped content and the number of gone references but none of its data
