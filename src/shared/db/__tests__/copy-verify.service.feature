Feature: Verify a target against the bundle it was loaded from (spec 084 Story 3, Git Issue #84)

  Background:
    Given a target loaded from a bundle of the source

  Scenario: A target loaded from the bundle matches it everywhere
    When I verify the target
    Then the verify should find no difference
    And the report should say "table languages: bundle 3, target 3, ok"
    And the report should say "language fr: bundle 13, target 13, ok"
    And the report should say "files: 14 ok, 0 missing, 0 differ"
    And the report should say "verify: ok"
    And the report should say "api base: https://test.example.org -> https://prod.example.org, 1 resolved document(s) rebased"
    And the report should say "uploads store: gcs bucket cms-prod-files"
    And the report should say "content store: gcs bucket cms-prod-content"

  Scenario: A missing row is reported for its table and its language
    Given the target lost the "phonemes" rows
    When I verify the target
    Then the verify should find differences
    And the report should say "table phonemes: bundle 1, target 0, DIFFERS"
    And the report should say "language fr: bundle 13, target 12, DIFFERS"
    And the report should say "verify: 2 difference(s)"

  Scenario: A changed row with the same count is a difference (Git Issue #105, finding (d))
    Given the target's "words" row "w-fr" has its "text" changed to "amie"
    When I verify the target
    Then the verify should find differences
    And the report should say "table words: bundle 1, target 1, contents DIFFER"
    And the report should say "language fr: bundle 13, target 13, ok"
    And the report should say "verify: 1 difference(s)"

  Scenario: A load into another API base verifies only against that base (Git Issue #105, finding (a))
    When I verify the target with the API base "https://other.example.org"
    Then the verify should find differences
    And the report should say "table app_content_versions: bundle 2, target 2, contents DIFFER"
    And the report should say "api base: https://test.example.org -> https://other.example.org, 1 resolved document(s) rebased"

  Scenario: The verify refuses the source's API base as the target's (Git Issue #105, review of #106)
    When I verify the target with the API base "https://test.example.org"
    Then the verify should fail with exit code 5 naming "is the API base of the source deployment"

  Scenario: A marked target verifies with --api-base only, not with its settings (Git Issue #105, review of #106)
    When I verify the target with only its settings naming the API base "https://prod.example.org"
    Then the verify should fail with exit code 2 naming "a marked target needs --api-base"

  Scenario: A bundle with resolved URLs needs the target's API base to verify (Git Issue #105, finding (a))
    When I verify the target without an API base
    Then the verify should fail with exit code 2 naming "--api-base"

  Scenario: A missing or changed file is reported
    Given the target uploads store lost "words/w-fr/audio.mp3"
    And the target content store holds other bytes at "static/icons/c-fr.png"
    When I verify the target
    Then the verify should find differences
    And the report should say "file uploads words/w-fr/audio.mp3: missing"
    And the report should say "file content static/icons/c-fr.png: differs"

  Scenario: Files the export could not find are reported
    Given a target loaded from a bundle exported while "words/w-fr/audio.mp3" was missing
    When I verify the target
    Then the verify should find differences
    And the report should say "missing in the bundle: uploads words/w-fr/audio.mp3 (words)"

  Scenario: An earlier recording whose file the source had lost is a warning, not a difference (Git Issue #39)
    Given a target loaded from a bundle of a source that keeps an earlier recording without its file
    When I verify the target
    Then the verify should find no difference
    And the report should say "warning: earlier recording missing in the bundle: uploads words/w-fr/audio/earlier.mp3"
    And the report should say "verify: ok"

  Scenario: A bundle that does not match its checksums is refused before comparing
    Given the bundle's "languages" table file is changed
    When I verify the target
    Then the verify should fail with exit code 1 naming "table languages"

  Scenario: An older version without reference rows verifies against its rebased URLs (Git Issue #105, review of #106)
    Given a target loaded from a bundle of a source that also holds an older version of "ac-fr"
    When I verify the target
    Then the verify should find no difference
    And the report should say "api base: https://test.example.org -> https://prod.example.org, 2 resolved document(s) rebased"

  Scenario: The verify refuses an --api-base that is not the target's PUBLIC_API_BASE (Git Issue #105, review nits)
    When I verify the target with the API base "https://prod.example.org" and its settings naming "https://other.example.org"
    Then the verify should fail with exit code 5 naming "--api-base https://prod.example.org is not the target's PUBLIC_API_BASE https://other.example.org"

  Scenario: The verify refuses the source's API base with its host in capitals (Git Issue #105, review of #108)
    When I verify the target with the API base "https://TEST.example.org"
    Then the verify should fail with exit code 5 naming "is the API base of the source deployment"

  Scenario: A load and a verify given the base in different spellings agree (Git Issue #105, second review of #108)
    When I verify the target with the API base "https://PROD.example.org:443" and its settings naming "https://prod.example.org"
    Then the verify should find no difference
    And the report should say "api base: https://test.example.org -> https://prod.example.org, 1 resolved document(s) rebased"
