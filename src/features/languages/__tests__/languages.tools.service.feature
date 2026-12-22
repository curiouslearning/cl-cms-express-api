Feature: languages_create when seeding fails after the language is created (spec 022 T004, research R6)
  The create cannot be undone silently, and a retry of the create would only say "already exists": the answer says
  the language exists as a draft and how to retry the seeding.

  Scenario: A known seeding error is a CONFLICT that says the language was created and how to retry
    Given the template seeding fails with a conflict "is not in setup"
    When an editor calls languages_create for "de" with seedFromTemplate true
    Then the call should fail with "CONFLICT"
    And the failure message should be "Language "de" was created as a draft, but seeding it from the template failed: is not in setup. Call languages_seed_from_template with this code to finish seeding (it skips what is already there); do not call languages_create again."
    And the failure message should not include "dry run"
    And the language "de" should exist as a "draft"
    And the write log line should carry the language code "de" with ok false

  Scenario: An unexpected seeding failure is INTERNAL, and the language still exists
    Given the template seeding fails unexpectedly
    When an editor calls languages_create for "de" with seedFromTemplate true
    Then the call should fail with "INTERNAL"
    And the language "de" should exist as a "draft"

  Scenario: Without seedFromTemplate the seeding port is never called
    Given the template seeding fails unexpectedly
    When an editor calls languages_create for "de" with seedFromTemplate false
    Then the call should succeed with seeded null

  Scenario Outline: A server-side seeding failure (<error>) stays INTERNAL and its cause is logged (T007)
    Given the template seeding fails with a <error>
    When an editor calls languages_create for "de" with seedFromTemplate true
    Then the call should fail with "INTERNAL"
    And the failure message should not include "was created as a draft"
    And the cause should be logged at error level for "languages_create"
    And the language "de" should exist as a "draft"

    Examples:
      | error                   |
      | ServiceUnavailableError |
      | CorruptStateError       |

  Scenario: A taken code with seedFromTemplate never reaches the seeding port (T010)
    Given the template seeding fails unexpectedly
    When an editor calls languages_create for "es" with seedFromTemplate true
    Then the call should fail with "CONFLICT"
    And the failure message should include "already exists"
    And the seeding port should have been called 0 times

  Scenario: languages_create tells clients an empty or missing native name takes the display name (Git Issue #152)
    When an editor lists the tools
    Then the input schema of "languages_create" should give "displayNameNative" no default
    And the input schema of "languages_create" should describe "displayNameNative" with "the display name is copied into it"
