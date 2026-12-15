Feature: The content copy plan and its table port (spec 084, Git Issue #84)

  Scenario: Every table of the schema is either moved or left behind, never both
    Then every table of the schema should be in exactly one of the copy plan's lists

  Scenario Outline: What the issue keeps on test stays behind
    Then the table "<table>" should be left behind

    Examples:
      | table                       |
      | users                       |
      | sessions                    |
      | mcp_tokens                  |
      | mcp_oauth_grants            |
      | upload_claims               |
      | pending_pack_deletions      |
      | previews                    |
      | revisions                   |

  Scenario: The requirement lists move, after the engines and books (Git Issue #105, finding (c))
    Then the tables "engine_requirement_versions, requirement_activations" should be moved after "engines, cores", with no language and no files

  Scenario: A child table comes after the parent it takes its language from
    Then every moved table with a parent should come after that parent

  Scenario Outline: A row's language comes from its own column or from its parent row
    Given a "graphemes" row "g1" of language "fr"
    Then the language of a "<table>" row <row> should be "<language>"

    Examples:
      | table           | row                          | language |
      | languages       | with code "fr"               | fr       |
      | words           | with language_code "sw"      | sw       |
      | grapheme_sounds | with grapheme_id "g1"        | fr       |
      | content_items   | with lang_code ""            | -        |
      | engines         | with slug "ftm"              | -        |

  Scenario: A memory transaction rolls its writes back when it fails
    Given memory copy tables
    When a transaction inserts 2 "languages" rows and then fails
    Then the "languages" table should hold 0 rows

  Scenario: A memory transaction keeps its writes when it succeeds
    Given memory copy tables
    When a transaction inserts 2 "languages" rows
    Then the "languages" table should hold 2 rows

  Scenario: A second transaction is refused while the first holds the lock
    Given memory copy tables
    When a transaction starts another transaction inside it
    Then the inner transaction should report the lock as held

  Scenario: A memory snapshot reads the tables and logs the snapshot each read ran in (Git Issue #105)
    Given memory copy tables
    When a transaction inserts 2 "languages" rows
    And a snapshot reads the "languages" table
    Then the snapshot should have read 2 rows
    And the read log should show 1 read in snapshot 1

  Scenario: A memory snapshot runs no SQL (Git Issue #105, review of #106)
    Given memory copy tables
    When a snapshot runs a SQL statement
    Then it should fail naming "the memory tables run no SQL"
