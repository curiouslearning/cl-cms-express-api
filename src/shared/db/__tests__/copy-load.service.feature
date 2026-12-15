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
    And the report should say "uploads store: gcs bucket cms-prod-files"
    And the report should say "content store: gcs bucket cms-prod-content"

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
    And the failure should say "run the dry run again: exit 8 naming the tables (the target already holds content in ...) means the rows were committed"
    And the failure should say "if --apply then says another copy-load is running, wait and run the dry run again"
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

  Scenario Outline: Stores not meant for the marked target are refused before anything is written (Git Issue #105, finding (b))
    Given the target's stores are "<stores>"
    When I load the bundle with --deployment "prod" and the bucket flags "<flags>"
    Then the load should fail with exit code 5 naming "<message>"
    And the target should be untouched

    Examples:
      | stores                                   | flags                                                             | message                                                          |
      | local data/objects, local data/content   |                                                                   | marked "prod" but its uploads store is the local folder data/objects |
      | gcs cms-prod-files, gcs cms-prod-content |                                                                   | confirm it with --uploads-bucket cms-prod-files                  |
      | gcs cms-prod-files, gcs cms-prod-content | --uploads-bucket cms-prod-files                                   | confirm it with --content-bucket cms-prod-content                |
      | gcs cms-prod-files, gcs cms-prod-content | --uploads-bucket cms-test-files --content-bucket cms-prod-content | --uploads-bucket cms-test-files does not match the configured uploads bucket cms-prod-files |
      | gcs cms-test-files, gcs cms-prod-content | --uploads-bucket cms-test-files --content-bucket cms-prod-content | the uploads bucket cms-test-files is the one the bundle's files came from |

  Scenario: A bucket flag with local folders is refused (Git Issue #105, finding (b))
    Given the target is not marked
    And the target's stores are "local data/objects, local data/content"
    When I apply the bundle without --deployment and the bucket flags "--uploads-bucket cms-prod-files"
    Then the load should fail with exit code 5 naming "--uploads-bucket cms-prod-files was given but the uploads store is the local folder data/objects"
    And the target should be untouched

  Scenario: An unmarked target may use local folders when the bundle came from local folders (Git Issue #105, finding (b))
    Given the bundle was exported from local folders
    And the target is not marked
    And the target's stores are "local data/objects, local data/content"
    When I apply the bundle without --deployment and the bucket flags ""
    Then the load should succeed
    And the report should say "uploads store: local folder data/objects"

  Scenario: Resolved URLs point at the target's API after the load (Git Issue #105, finding (a))
    When I apply the bundle with --deployment "prod"
    Then the load should succeed
    And the target's "acv-fr" resolved document should hold "https://prod.example.org/api/words/w-fr/audio" at "/word/audioUrl"
    And the target's "acv-fr" resolved document should hold "https://test.example.org/keep" at "/linkUrl"
    And the report should say "api base: https://test.example.org -> https://prod.example.org, 1 resolved document(s) rebased"

  Scenario: Equal API bases leave every row as it is in the bundle (Git Issue #105, finding (a))
    Given the bundle was exported from an unmarked database
    And the target's API base is "https://test.example.org"
    When I apply the bundle with --deployment "prod"
    Then the load should succeed
    And every moved table on the target should hold the bundle's rows
    And the report should say "api base: https://test.example.org, unchanged"

  Scenario: A bundle with resolved URLs needs the target's API base (Git Issue #105, finding (a))
    Given the target has no API base
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 2 naming "--api-base"
    And the target should be untouched

  Scenario: Every file is written before the row transaction, outside it (Git Issue #105, finding (f))
    When I apply the bundle with --deployment "prod"
    Then the load should succeed
    And every file should have been written before the row transaction started

  Scenario: A failed file write leaves no row, and a new load completes (Git Issue #105, finding (f))
    Given the target uploads store fails when writing "words/w-fr/audio.mp3"
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 1 naming "words/w-fr/audio.mp3"
    And no row transaction should have started
    And the target tables should be empty
    When the target stops failing
    And I apply the bundle with --deployment "prod"
    Then the load should succeed
    And every moved table on the target should hold the bundle's rows

  Scenario: A file another writer put meanwhile with other bytes stops the load before any row (Git Issue #105, finding (f))
    Given another writer puts other bytes at "words/w-fr/audio.mp3" just before the load writes it
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 8 naming "words/w-fr/audio.mp3"
    And no row transaction should have started
    And the target tables should be empty

  Scenario: A file another writer put meanwhile with the same bytes counts as present (Git Issue #105, finding (f))
    Given another writer puts the same bytes at "words/w-fr/audio.mp3" just before the load writes it
    When I apply the bundle with --deployment "prod"
    Then the load should succeed
    And the report should say "1 already present"

  Scenario: An older version without reference rows is rebased too (Git Issue #105, review of #106)
    Given a bundle exported from a source that also holds an older version of "ac-fr"
    When I apply the bundle with --deployment "prod"
    Then the load should succeed
    And the target's "acv-fr-0" resolved document should hold "https://prod.example.org/api/words/w-fr/audio" at "/word/audioUrl"
    And the target's "acv-fr" resolved document should hold "https://test.example.org/keep" at "/linkUrl"
    And the report should say "api base: https://test.example.org -> https://prod.example.org, 2 resolved document(s) rebased"

  Scenario: The source's API base is refused as the target's (Git Issue #105, review of #106)
    Given the target's API base is "https://test.example.org"
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 5 naming "is the API base of the source deployment"
    And the target should be untouched

  Scenario: A marked target takes its API base from --api-base only, not from its settings (Git Issue #105, review of #106)
    Given the target has no API base
    And the target's settings name the API base "https://prod.example.org"
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 2 naming "a marked target needs --api-base"
    And the target should be untouched

  Scenario: An unmarked target may take its API base from its settings (Git Issue #105, review of #106)
    Given the target is not marked
    And the target has no API base
    And the target's settings name the API base "https://trial.example.org"
    When I apply the bundle without --deployment and the bucket flags "--uploads-bucket cms-prod-files --content-bucket cms-prod-content"
    Then the load should succeed
    And the report should say "api base: https://test.example.org -> https://trial.example.org, 1 resolved document(s) rebased"

  Scenario: A file already there with the same bytes but another content type is a conflict (Git Issue #105, review of #106)
    Given the target uploads store already holds "words/w-fr/audio.mp3" with the same bytes and the content type "text/plain"
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 8 naming "uploads words/w-fr/audio.mp3 (content type text/plain, not audio/mpeg)"
    And the target tables should be empty

  Scenario: A public file already there with the same bytes but another Cache-Control is a conflict (Git Issue #105, review of #106)
    Given the target content store already holds "static/icons/c-fr.png" with the same bytes and the Cache-Control "no-store"
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 8 naming "content static/icons/c-fr.png (Cache-Control no-store, not public, max-age=31536000, immutable)"

  Scenario: A public file already there with the same bytes but no Cache-Control is a conflict on GCS (Git Issue #105, review nits)
    Given the target content store already holds "static/icons/c-fr.png" with the same bytes and no Cache-Control
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 8 naming "content static/icons/c-fr.png (Cache-Control none, not public, max-age=31536000, immutable)"
    And the target tables should be empty

  Scenario: A local store does not compare Cache-Control (Git Issue #105, review nits)
    Given the bundle was exported from local folders
    And the target is not marked
    And the target's stores are "local data/objects, local data/content"
    And the target content store already holds "static/icons/c-fr.png" with the same bytes and the Cache-Control "no-store"
    When I apply the bundle without --deployment and the bucket flags ""
    Then the load should succeed
    And the report should say "1 already present"

  Scenario: A file another writer put meanwhile with the same bytes but another content type stops the load (Git Issue #105, review of #106)
    Given another writer puts the same bytes with the content type "text/plain" at "words/w-fr/audio.mp3" just before the load writes it
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 8 naming "words/w-fr/audio.mp3"
    And no row transaction should have started

  Scenario: Local folders are refused when the bundle's files came from GCS, marked target or not (Git Issue #105, review of #106)
    Given the target is not marked
    And the target's stores are "local data/objects, local data/content"
    When I apply the bundle without --deployment and the bucket flags ""
    Then the load should fail with exit code 5 naming "the uploads store is the local folder data/objects but the bundle's uploads files came from the GCS bucket cms-test-files"
    And the target tables should be empty

  Scenario: An --api-base that is not the target's PUBLIC_API_BASE is refused on a marked target (Git Issue #105, review nits)
    Given the target's settings name the API base "https://other.example.org"
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 5 naming "--api-base https://prod.example.org is not the target's PUBLIC_API_BASE https://other.example.org"
    And the target should be untouched

  Scenario: An --api-base that is not the target's PUBLIC_API_BASE is refused on an unmarked target too (Git Issue #105, review nits)
    Given the target is not marked
    And the target's settings name the API base "https://other.example.org"
    When I apply the bundle without --deployment and the bucket flags "--uploads-bucket cms-prod-files --content-bucket cms-prod-content"
    Then the load should fail with exit code 5 naming "--api-base https://prod.example.org is not the target's PUBLIC_API_BASE https://other.example.org"
    And the target should be untouched

  Scenario Outline: The source's API base is refused whatever the case of its host or an explicit default port (Git Issue #105, review of #108)
    Given the target's API base is "<base>"
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 5 naming "is the API base of the source deployment"
    And the target should be untouched

    Examples:
      | base                         |
      | https://TEST.example.org     |
      | https://test.example.org:443 |
      | HTTPS://Test.Example.org     |
      | http://test.example.org      |

  Scenario: An --api-base that differs from PUBLIC_API_BASE only in the case of its host passes, and the settings' spelling is written (Git Issue #105, review of #108)
    Given the target's settings name the API base "https://PROD.example.org"
    When I load the bundle with --deployment "prod"
    Then the load should succeed as a dry run
    And the report should say "api base: https://test.example.org -> https://PROD.example.org, 1 resolved document(s) rebased"

  Scenario: An --api-base with a user name or password is refused even when PUBLIC_API_BASE is set, without showing them (Git Issue #105, third review of #108)
    Given the target's API base is "https://admin:pw@prod.example.org"
    And the target's settings name the API base "https://other.example.org"
    When I apply the bundle with --deployment "prod"
    Then the load should fail with exit code 2 naming "--api-base must not carry a user name or password"
    And the failure should not mention "admin:pw"
    And the target should be untouched

  Scenario: Without PUBLIC_API_BASE, an --api-base with a user name or password is refused (Git Issue #105, second review of #108)
    Given the target's API base is "https://admin:pw@prod.example.org"
    When I load the bundle with --deployment "prod"
    Then the load should fail with exit code 2 naming "--api-base must not carry a user name or password"
    And the target should be untouched
