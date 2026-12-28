Feature: Manifest states: promote, move back (#122)
  The manifests service over the mock repository, a recording QA location and a recording state-change port. Swahili
  is active, with ready packs of Feed The Monster and The Cat. The clock reads 2026-12-19 11:00 UTC. Each game's asset
  check is "complete" unless a scenario says otherwise. A person acts with their user id, written in brackets after
  their email (editor@… is u-editor, admin@… is u-admin); Publish names the publisher by email only.

  Background:
    Given the language "sw" with the ready packs of Feed The Monster and The Cat
    And the manifest "m-1", a study of "sw" in "development" at version 2, holding "ftm, crwp:the-cat"

  Scenario: Promoting moves a manifest from Development to QA: its file first, then the state, then the index (Story 3)
    When "editor@curiouslearning.org" promotes "m-1"
    Then the answer should be "m-1" in the state "qa" at version 2
    And the stored manifest "m-1" should be in the state "qa"
    And the QA location should have done "write m-1 (development), index"
    And the state changes should be "m-1 sw study v2: development to qa, promote, succeeded, by editor@curiouslearning.org (u-editor) at 11:00"

  Scenario: Promoting is refused while a game that would ship fails its check; a game that is off is not checked (Story 3)
    Given the asset check of "ftm" is "blocking" and of "crwp:the-cat" "check-failed"
    When "editor@curiouslearning.org" promotes "m-1"
    Then the conflict "CROSS_CHECK_FAILED" should name "ftm blocking, crwp:the-cat check-failed"
    And the stored manifest "m-1" should be in the state "development"
    And the QA location should have done ""
    And the state changes should be "m-1 sw study v2: development to qa, promote, refused CROSS_CHECK_FAILED, by editor@curiouslearning.org (u-editor) at 11:00"
    Given the game "crwp:the-cat" of "m-1" is off
    And the asset check of "ftm" is "warnings" and of "crwp:the-cat" "blocking"
    When "editor@curiouslearning.org" promotes "m-1"
    Then the answer should be "m-1" in the state "qa" at version 2

  Scenario: A check that cannot run at all refuses the promote too
    Given the asset check itself breaks
    When "editor@curiouslearning.org" promotes "m-1"
    Then the conflict "CROSS_CHECK_FAILED" should name "ftm check-failed, crwp:the-cat check-failed"

  Scenario: A manifest with no game that would ship is refused
    Given the game "ftm" of "m-1" is off
    And the game "crwp:the-cat" of "m-1" is off
    When "editor@curiouslearning.org" promotes "m-1"
    Then the refusal "NOTHING_TO_PROMOTE" should be raised
    And the stored manifest "m-1" should be in the state "development"

  Scenario Outline: Only a manifest in Development is promoted
    Given the manifest "m-1" is in "<state>"
    When "editor@curiouslearning.org" promotes "m-1"
    Then the conflict "MANIFEST_NOT_IN_DEVELOPMENT" should be raised
    And the state changes should be "m-1 sw study v2: <state> to qa, promote, refused MANIFEST_NOT_IN_DEVELOPMENT, by editor@curiouslearning.org (u-editor) at 11:00"

    Examples:
      | state      |
      | qa         |
      | production |

  Scenario: A promote based on an old version is refused
    When "editor@curiouslearning.org" promotes "m-1" based on version 1
    Then the conflict "MANIFEST_CHANGED" should be raised

  Scenario: A QA location that cannot be written changes nothing
    Given the QA location fails to write
    When "editor@curiouslearning.org" promotes "m-1"
    Then the error "SERVICE_UNAVAILABLE" should be raised
    And the stored manifest "m-1" should be in the state "development"
    And the state changes should be "m-1 sw study v2: development to qa, promote, failed SERVICE_UNAVAILABLE, by editor@curiouslearning.org (u-editor) at 11:00"

  Scenario: An unexpected failure is told with the message the caller gets, never its own text
    Given the QA location breaks unexpectedly with "bucket key secret-123 refused"
    When "editor@curiouslearning.org" promotes "m-1"
    Then the state changes should be "m-1 sw study v2: development to qa, promote, failed INTERNAL_ERROR, by editor@curiouslearning.org (u-editor) at 11:00"
    And the last state change's reason should be "INTERNAL_ERROR: Internal server error"

  Scenario: An index that cannot be rewritten after the promote is logged; the promote stands
    Given the QA index fails to be rewritten
    When "editor@curiouslearning.org" promotes "m-1"
    Then the answer should be "m-1" in the state "qa" at version 2
    And a warning "the QA index could not be rewritten" should have been logged

  Scenario: Moving back returns a manifest from QA to Development and removes its file (Story 3)
    Given the manifest "m-1" is in "qa"
    When "admin@curiouslearning.org" moves "m-1" back
    Then the answer should be "m-1" in the state "development" at version 2
    And the QA location should have done "remove m-1, index"
    And the state changes should be "m-1 sw study v2: qa to development, move-back, succeeded, by admin@curiouslearning.org (u-admin) at 11:00"

  Scenario: A QA file that cannot be removed after the move back is logged; the move back stands and the index drops it
    Given the manifest "m-1" is in "qa"
    And the QA location fails to remove files
    When "admin@curiouslearning.org" moves "m-1" back
    Then the answer should be "m-1" in the state "development" at version 2
    And the QA location should have done "index"
    And a warning "a moved back manifest could not be removed from the QA location" should have been logged
    And the state changes should be "m-1 sw study v2: qa to development, move-back, succeeded, by admin@curiouslearning.org (u-admin) at 11:00"

  Scenario Outline: Only a manifest in QA is moved back
    Given the manifest "m-1" is in "<state>"
    When "admin@curiouslearning.org" moves "m-1" back
    Then the conflict "MANIFEST_NOT_IN_QA" should be raised
    And the state changes should be "m-1 sw study v2: <state> to development, move-back, refused MANIFEST_NOT_IN_QA, by admin@curiouslearning.org (u-admin) at 11:00"

    Examples:
      | state       |
      | development |
      | production  |

  Scenario: Unknown manifests are not found
    When "editor@curiouslearning.org" promotes "m-9"
    Then the error "NOT_FOUND" should be raised
    When "editor@curiouslearning.org" moves "m-9" back
    Then the error "NOT_FOUND" should be raised
    And the state changes should be ""

  Scenario Outline: A token refused on promote or move back is told, whatever the manifest's state (#172)
    When a token of "admin@curiouslearning.org" is refused to <action> "m-1"
    Then the state changes should be "m-1 sw study v2: development to <to>, <action>, refused TOKEN_NOT_ALLOWED, by admin@curiouslearning.org (u-admin) at 11:00"
    And the last state change's reason should be "TOKEN_NOT_ALLOWED: This action requires a signed-in session"
    And the stored manifest "m-1" should be in the state "development"

    Examples:
      | action    | to          |
      | promote   | qa          |
      | move-back | development |

  Scenario: A token refused on an unknown manifest is not told (#172)
    When a token of "admin@curiouslearning.org" is refused to promote "m-9"
    Then the state changes should be ""

  Scenario: A token refused on a manifest that cannot be read leaves a warning (#172)
    Given the manifests cannot be read
    When a token of "admin@curiouslearning.org" is refused to promote "m-1"
    Then the state changes should be ""
    And a warning "a token refused on a manifest could not be recorded" should have been logged

  Scenario: A refused token's entry that cannot be made for any other cause leaves a warning too, and never throws (#172)
    Given the clock breaks
    When a token of "admin@curiouslearning.org" is refused to promote "m-1"
    Then the state changes should be ""
    And a warning "a token refused on a manifest could not be recorded" should have been logged

  Scenario Outline: A manifest in QA cannot be changed: move it back first (Story 3)
    Given the manifest "m-1" is in "qa"
    When "editor@curiouslearning.org" tries to <change> "m-1"
    Then the conflict "MANIFEST_IN_QA" should be raised
    And the stored manifest "m-1" should be in the state "qa" at version 2

    Examples:
      | change                      |
      | rename                      |
      | describe                    |
      | add "crwp:the-dog" to       |
      | switch "ftm" off in         |
      | retitle "ftm" in            |
      | remove "ftm" from           |
      | pin the "lang" of "ftm" in  |
      | reorder                     |
      | delete                      |

  Scenario: The Apps tab cannot change a language manifest in QA either (Story 3)
    Given the language manifest "m-sw" of "sw" in "qa" holding "ftm"
    When the Apps tab of "sw" switches "ftm" off
    Then the conflict "MANIFEST_IN_QA" should be raised
    And the stored manifest "m-sw" should be in the state "qa" at version 1

  Scenario Outline: A change in Development or Production keeps the state (Story 1)
    Given the manifest "m-1" is in "<state>"
    When "editor@curiouslearning.org" tries to rename "m-1"
    Then the stored manifest "m-1" should be in the state "<state>" at version 3

    Examples:
      | state       |
      | development |
      | production  |

  Scenario: A Publish moves the manifests it wrote to Production; a QA file is removed and the index rewritten (Story 4)
    Given the manifest "m-1" is in "qa"
    And the language manifest "m-sw" of "sw" in "production" holding "ftm"
    When "admin@curiouslearning.org" publishes "m-1 v2, m-sw v1"
    Then the stored manifest "m-1" should be in the state "production" at version 2
    And the stored manifest "m-sw" should be in the state "production" at version 1
    And the QA location should have done "remove m-1, index"
    And the state changes should be "m-1 sw study v2: qa to production, publish, succeeded, by admin@curiouslearning.org at 11:00"

  Scenario: A manifest moved back while the Publish ran keeps its state: it is logged (Story 4)
    When "admin@curiouslearning.org" publishes "m-1 v2"
    Then the stored manifest "m-1" should be in the state "development" at version 2
    And the QA location should have done ""
    And the state changes should be ""
    And a warning "a published manifest changed since Publish read it: its state is kept" should have been logged

  Scenario: A manifest moved back, changed and promoted again while the Publish ran stays in QA: its new version never shipped (Story 4)
    Given the manifest "m-1" is in "qa" at version 3
    When "admin@curiouslearning.org" publishes "m-1 v2"
    Then the stored manifest "m-1" should be in the state "qa" at version 3
    And the QA location should have done ""
    And the state changes should be ""
    And a warning "a published manifest changed since Publish read it: its state is kept" should have been logged

  Scenario: A manifest deleted since, and one already in Production, are passed over
    When "admin@curiouslearning.org" publishes "m-9 v1"
    Then the QA location should have done ""
    And the state changes should be ""
