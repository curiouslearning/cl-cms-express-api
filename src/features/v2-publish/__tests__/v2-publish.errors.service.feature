Feature: The generator never returns an invalid file (spec 031 US2, CLT-207)
  A broken snapshot is refused before any path is built; a file that breaks the v2 format is refused with an error that
  names the file and the field. The error carries the file and issues as data.

  Scenario Outline: A language code that is not a slug is refused, naming the code (US2.6)
    Given a snapshot with the active language "<code>" and one visible app
    When the v2 files are generated
    Then it should fail for the file "static/v2/index.json" at "/languages" naming "<code>"

    Examples:
      | code     |
      | Spanish  |
      | es/../x  |
      |          |

  Scenario: A language code listed twice is refused, naming the code (US2.6)
    Given a snapshot with the active language "es" and one visible app
    And the language "es" is listed again as a draft
    When the v2 files are generated
    Then it should fail for the file "static/v2/index.json" at "/languages" naming "es"

  Scenario: A language whose app list belongs to another language is refused (US2.6)
    Given a snapshot with the active language "es" and one visible app
    And the app list of "es" says it is for "fr"
    When the v2 files are generated
    Then it should fail for the file "static/v2/languages/es.json" at "/langCode" naming "es"
    And the error should also name "fr"

  Scenario Outline: A bad revision or publish time with no publishable language names the index (US2.2)
    Given a snapshot with no publishable language, the revision <revision> and the publish time "<publishedAt>"
    When the v2 files are generated
    Then it should fail for the file "static/v2/index.json" at "<path>"

    Examples:
      | revision | publishedAt               | path         |
      | 0        | 2026-11-20T09:30:00.000Z  | /revision    |
      | 1        | 2026-11-20T09:30:00+02:00 | /publishedAt |
      | 1        | 2026-02-30T09:30:00.000Z  | /publishedAt |

  Scenario: A bad revision with a publishable language names that language file first (US2.3)
    Given a snapshot with the active language "es" and one visible app
    And the revision is 0
    When the v2 files are generated
    Then it should fail for the file "static/v2/languages/es.json" at "/revision"

  Scenario: The error states the file and every issue, as text and as data (US2.9)
    Given a snapshot with no publishable language, the revision 0 and the publish time "2026-11-20T09:30:00+02:00"
    When the v2 files are generated
    Then the error should be a "V2GenerateError" whose message is "Invalid v2 file <file>: " followed by every issue

  Scenario: The first failing file in output order is named (US2.7)
    Given a snapshot with the active language "es" and one visible app
    And the language "es" has an empty native name and its app an empty title
    When the v2 files are generated
    Then it should fail for the file "static/v2/languages/es.json" at "/apps/0/title"

  Scenario: A validator passed in is the one used (C-002)
    Given a snapshot with the active language "es" and one visible app
    When the v2 files are generated with a validator that refuses every index
    Then it should fail for the file "static/v2/index.json" at "/fake"

  Scenario Outline: The snapshot is never changed (US2.8)
    Given a snapshot with the active language "es" and one visible app
    And the revision is <revision>
    When the v2 files are generated
    Then the snapshot should be unchanged

    Examples:
      | revision |
      | 1        |
      | 0        |
