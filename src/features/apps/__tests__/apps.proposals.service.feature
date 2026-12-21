Feature: An engine upload's schema file becomes its app's proposal, never a version (Git Issue #119)
  The upload reads the file before the ZIP is stored and hands back a save step that runs once the upload is recorded.
  The file is converted as an imported schema is and checked against the app's latest version. A valid file is kept as
  the proposal of the app linked to the engine at the save step, unless it equals that latest version; an admin saves it
  as a version. Nothing here fails the upload: every outcome is a notice.

  Background:
    Given the app "Garden" linked to the engine "garden" with a schema at version "1.0.0"
    And the engine "orchard" with no linked app

  Scenario: A valid file is read before the save step and stored as the app's proposal
    Given the engine ZIP carries a schema at version "1.1.0"
    When upload "item-1" of the engine "garden" by "dev@curiouslearning.org" is opened
    Then the schema file should have been read once
    And "Garden" should have no proposal
    When the upload's save step runs
    Then the outcome should be "proposed" for "Garden"
    And "Garden" should have the proposal of upload "item-1" of the engine "garden" at version "1.1.0" by "dev@curiouslearning.org"
    And "Garden" should still have 1 schema version

  Scenario: A newer upload's proposal replaces the one before
    Given "Garden" has the proposal of upload "item-1" at version "1.1.0"
    And the engine ZIP carries a schema at version "1.2.0"
    When upload "item-2" of the engine "garden" by "editor@curiouslearning.org" is opened and saved
    Then "Garden" should have the proposal of upload "item-2" of the engine "garden" at version "1.2.0" by "editor@curiouslearning.org"

  Scenario: A file equal to the latest version stores nothing
    Given "Garden" has the proposal of upload "item-1" at version "1.1.0"
    And the engine ZIP carries a schema at version "1.0.0"
    When upload "item-2" of the engine "garden" by "dev@curiouslearning.org" is opened and saved
    Then the outcome should be "unchanged" for "Garden" at revision 1
    And "Garden" should have the proposal of upload "item-1" of the engine "garden" at version "1.1.0" by "dev@curiouslearning.org"

  Scenario: An engine without a linked app stores nothing
    Given the engine ZIP carries a schema at version "1.1.0"
    When upload "item-1" of the engine "orchard" by "dev@curiouslearning.org" is opened and saved
    Then the outcome should be "unlinked"

  Scenario: A ZIP without the file says so
    Given the engine ZIP carries no schema file
    When upload "item-1" of the engine "garden" by "dev@curiouslearning.org" is opened and saved
    Then the outcome should be "none"

  Scenario Outline: A refused file stores nothing and says why
    Given the engine ZIP carries <file>
    When upload "item-1" of the engine "garden" by "dev@curiouslearning.org" is opened and saved
    Then the outcome should be "invalid" with a message containing "<reason>"
    And "Garden" should have no proposal

    Examples:
      | file                                            | reason                                  |
      | a schema file the reader refuses as "too large" | too large                               |
      | a schema the import refuses                     | content-schema.json cannot be imported  |
      | a schema whose pattern "(a+)+$" is unsafe       | is refused: a repeated group            |
      | a schema at version "nope"                      | is not a semantic version               |

  Scenario: A failure to store is an error notice with a fixed message; the failure is logged, not answered
    Given the engine ZIP carries a schema at version "1.1.0"
    And the proposals store fails
    When upload "item-1" of the engine "garden" by "dev@curiouslearning.org" is opened and saved
    Then the outcome should be "error" with the message "the proposal could not be stored"
    And the failure should be logged for upload "item-1" of the engine "garden" as "the store is down"

  Scenario: Reading a proposal answers it as an import result, checked against the latest version now
    Given "Garden" has the proposal of upload "item-1" at version "2.0.0"
    When the proposal of "Garden" is read
    Then the proposal should be an "import-upload" import of version "2.0.0" from upload "item-1" of the engine "garden", checked ok

  Scenario: Reading or dismissing without a proposal is not found
    When the proposal of "Garden" is read
    Then it should fail as not found
    When the proposal of upload "item-1" of "Garden" is dismissed
    Then it should fail as not found

  Scenario: A proposal from an engine the app is no longer linked to is ignored, not served
    Given "Garden" has the proposal of upload "item-1" of the engine "orchard" at version "1.1.0"
    When the proposal of "Garden" is read
    Then it should fail as not found

  Scenario: Reading the proposal of an unknown app is not found
    When the proposal of an unknown app is read
    Then it should fail as not found

  Scenario: Dismissing a proposal removes it
    Given "Garden" has the proposal of upload "item-1" at version "1.1.0"
    When the proposal of upload "item-1" of "Garden" is dismissed
    Then "Garden" should have no proposal

  Scenario: Dismissing a proposal a newer upload replaced is a conflict and deletes nothing
    Given "Garden" has the proposal of upload "item-2" at version "1.2.0"
    When the proposal of upload "item-1" of "Garden" is dismissed
    Then it should fail as a conflict "SCHEMA_PROPOSAL_REPLACED" naming upload "item-2"
    And "Garden" should have the proposal of upload "item-2" of the engine "garden" at version "1.2.0" by "dev@curiouslearning.org"
