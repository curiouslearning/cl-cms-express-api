Feature: The schema file of an uploaded engine ZIP is read strictly (Git Issue #119)
  An engine ZIP may carry content-schema.json at its root or one folder down. The ZIP is untrusted: only that one entry
  is read, through the ZIP's own index, at most 5 MB of it, as UTF-8 JSON whose root is an object, with no U+0000.
  Anything else is refused with a reason; nothing in the ZIP is run.

  Scenario: A ZIP without the file has no schema
    Given an engine ZIP holding "index.html"
    When its schema file is read
    Then there should be no schema file

  Scenario Outline: The file is found at the root or one folder down, and the shallowest wins
    Given an engine ZIP holding <entries>
    When its schema file is read
    Then the schema file should be the object with the title <title>

    Examples:
      | entries                                                         | title  |
      | "content-schema.json=root"                                      | "root" |
      | "game/content-schema.json=folder"                               | "folder" |
      | "game/content-schema.json=folder, content-schema.json=root"     | "root" |

  Scenario: A file deeper than one folder is not looked for
    Given an engine ZIP holding "a/b/content-schema.json=deep"
    When its schema file is read
    Then there should be no schema file

  Scenario: Two files at the same shallowest depth are refused
    Given an engine ZIP holding "a/content-schema.json=one, b/content-schema.json=two"
    When its schema file is read
    Then reading should be refused with "more than one content-schema.json"

  Scenario: A file that says it is larger than 5 MB is refused before any byte is read
    Given a ZIP reader whose content-schema.json says it unpacks to 5242881 bytes
    When its schema file is read
    Then reading should be refused with "at most 5 MB"
    And no entry should have been opened

  Scenario: A file that unpacks to more than 5 MB is refused, whatever it said
    Given a ZIP reader whose content-schema.json says it unpacks to 10 bytes but streams 5242881
    When its schema file is read
    Then reading should be refused with "at most 5 MB"

  Scenario Outline: Encrypted and symlink entries are refused
    Given a ZIP reader whose content-schema.json is <kind>
    When its schema file is read
    Then reading should be refused with "<reason>"

    Examples:
      | kind      | reason       |
      | encrypted | is encrypted |
      | a symlink | is a link    |

  Scenario: A leading byte order mark is dropped
    Given an engine ZIP whose content-schema.json is the bytes "EF BB BF" then "{\"title\":\"bom\"}"
    When its schema file is read
    Then the schema file should be the object with the title "bom"

  Scenario Outline: A file that is not a JSON object of clean UTF-8 is refused
    Given an engine ZIP whose content-schema.json is <content>
    When its schema file is read
    Then reading should be refused with "<reason>"

    Examples:
      | content                                      | reason                          |
      | the bytes "FF FE" then "{}"                  | is not UTF-8                    |
      | the text "{not json"                         | is not JSON                     |
      | the text "[1, 2]"                            | must be a JSON object           |
      | the text "{\"title\":\"a\\u0000b\"}"         | NUL character (U+0000)          |
      | the text "{\"a\\u0000\":1}"                  | NUL character (U+0000)          |
