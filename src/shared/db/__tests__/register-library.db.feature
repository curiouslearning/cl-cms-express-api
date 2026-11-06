Feature: db register-library catches existing rows up with the library registry (spec 019 T025)
  A deployed database keeps the phonics rows written before migrations 0015 to 0020, and they have no registry row.
  `register-library` registers them through the app's own registry writer, one transaction per language, and never
  touches an existing registry row, an app, a content or a file. It is idempotent.

  Background:
    Given a migrated database whose "en" phonics rows were written by the app and then lost their registry rows
    And hand-made "es" rows with no registry row: graphemes, phonemes, words, a syllable, a sentence, and an app with a content using them

  Scenario: A dry run lists what it would register and writes nothing
    When I run register-library with the arguments "--dry-run"
    Then it should not have failed
    And the report should mention "dry run: nothing is written"
    And the report should mention "es grapheme: 2 would be registered, 0 already"
    And the report should mention "es word: 2 would be registered, 0 already"
    And the registry should hold 0 rows
    And apps and contents should be unchanged

  Scenario: A real run registers every live asset exactly once, with the app's keys and fingerprints
    When I run register-library with the arguments ""
    Then it should not have failed
    And the report should mention "es grapheme: 2 registered, 0 already"
    And the report should mention "es word: 2 registered, 0 already"
    And the report should mention "es syllable: 1 registered, 0 already"
    And the report should mention "es sentence: 1 registered, 0 already"
    And every asset row should have exactly one live registry row
    And the "en" registry rows should equal the ones the app wrote
    And the "es" word keys should be "es.word.cat" and "es.word.cat-2"
    And the "es" grapheme with a legacy audio file should carry the legacy fingerprint
    And apps and contents should be unchanged

  Scenario: A second run registers nothing and changes nothing
    When I run register-library with the arguments ""
    And I remember the registry
    And I run register-library with the arguments ""
    Then it should not have failed
    And the report should mention "es word: 0 registered, 2 already"
    And the registry should be as remembered

  Scenario: An existing registry row is never updated
    Given the "es" word "cat" already has a registry row with another text
    When I run register-library with the arguments "--language es"
    Then it should not have failed
    And the report should mention "es word: 1 registered, 1 already"
    And the "es" word "cat" row should still have that other text

  Scenario: One language only
    When I run register-library with the arguments "--language es"
    Then it should not have failed
    And the registry should hold only "es" rows

  Scenario: A language that is not in the database is a usage error
    When I run register-library with the arguments "--language zz"
    Then it should fail with exit code 2 naming "--language zz is not a language"
    And the registry should hold 0 rows

  Scenario Outline: A deployment name that does not match refuses before any write, exit code 5
    Given the database is marked as "<marker>"
    When I run register-library with the arguments "<args>"
    Then it should fail with exit code 5 naming "<message>"
    And the registry should hold 0 rows

    Examples:
      | marker | args                    | message                                      |
      | test   |                         | confirm with --deployment test               |
      | test   | --deployment prod       | does not match the database's marker "test"  |
      |        | --deployment test       | the database is not marked as a deployment   |

  Scenario: A marked database is registered when --deployment names it
    Given the database is marked as "test"
    When I run register-library with the arguments "--deployment test"
    Then it should not have failed
    And every asset row should have exactly one live registry row

  Scenario: A schema that is not at head refuses, exit code 7, before any write
    Given the schema is rolled back to "0019_sentences"
    When I run register-library with the arguments ""
    Then it should fail with exit code 7 naming "the schema is not at head"
    And the registry should hold 0 rows

  Scenario: A registry failure leaves the language untouched
    Given the registry cannot take the "es" sentence
    When I run register-library with the arguments ""
    Then it should fail with exit code 1 naming "es was left untouched"
    And the registry should hold 0 rows of "es"
