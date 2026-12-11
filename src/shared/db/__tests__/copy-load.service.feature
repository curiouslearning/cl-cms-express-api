Feature: Load a bundle into another environment, dry run first (spec 084 Story 2, Git Issue #84)

  Background:
    Given a bundle exported from the source deployment "test" at head "0033_ui_texts"
    And an empty target at head "0033_ui_texts" marked as the deployment "prod"

  Scenario: Without --apply nothing is written and the plan is reported
    When I load the bundle with --deployment "prod"
    Then the load should succeed as a dry run
    And the report should say "dry run: nothing was written"
    And the report should say "table languages: 3 row(s) to write"
    And the target should be untouched

  Scenario: With --apply every row and file is in the target
    When I apply the bundle with --deployment "prod"
    Then the load should succeed
    And every moved table on the target should hold the bundle's rows
    And every bundle file should be in its target store with the same bytes
    And the target's public pack files should carry the immutable cache time
    And every moved table's counters should have been moved on
    And the report should say "applied"

  Scenario: A target that already holds content is refused
    Given the target's "engines" table holds a row
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 8 naming "engines"
    And the target stores should be empty

  Scenario: The dry run refuses a target that already holds content too
    Given the target's "languages" table holds a row
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 8 naming "languages"

  Scenario: A bundle that does not match its checksums is refused
    Given the bundle's "words" table file is changed
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 1 naming "table words"
    And the target should be untouched

  Scenario: A target at another schema head is refused
    Given the target is at head "0032_language_apps"
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 7 naming "0033_ui_texts"
    And the target should be untouched

  Scenario Outline: A marked target needs its own name in --deployment
    When I apply the bundle with --deployment "<given>"
    Then the load should fail with exit code 5 naming "<message>"
    And the target should be untouched

    Examples:
      | given | message                       |
      |       | confirm with --deployment prod |
      | test  | does not match                |

  Scenario: A bundle is never loaded back into the deployment it came from
    Given the target is marked as the deployment "test"
    When I apply the bundle with --deployment "test"
    Then the load should fail with exit code 5 naming "came from"
    And the target should be untouched

  Scenario: A file already in the target store with the same bytes is skipped
    Given the target uploads store already holds "words/w-fr/audio.mp3" as in the bundle
    When I apply the bundle with --deployment "prod"
    Then the load should succeed
    And the report should say "1 already present"

  Scenario: A file already in the target store with other bytes is refused before anything is written
    Given the target uploads store holds "words/w-fr/audio.mp3" with other bytes
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 8 naming "words/w-fr/audio.mp3"
    And the target tables should be empty
    And the target content store should be empty

  Scenario: A failed table write leaves no row and names the files written
    Given the target fails when inserting into "apps"
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 1 naming "rolled back"
    And the target tables should be empty
    And the failure should list the files written
    When the target stops failing
    And I apply the bundle with --deployment "prod"
    Then the load should succeed
    And every moved table on the target should hold the bundle's rows

  Scenario: Two loads at once: the second is refused
    Given another load holds the target's lock
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 1 naming "another copy-load"

  Scenario: An unmarked throwaway target needs no --deployment
    Given the target is not marked
    When I apply the bundle without --deployment
    Then the load should succeed
