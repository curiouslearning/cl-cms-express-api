Feature: Finding NUL in text input (Git Issue #149)
  Postgres text cannot hold U+0000, so text input that holds it is refused before it reaches a route, a tool or the
  database. The helper finds where a NUL sits in a parsed value (every string and every key, at any depth) and names
  each place as a validation issue, its path relative to the value, as a schema parse of that value would.

  Scenario Outline: A NUL is found wherever it sits, and its place is named
    When I look for NUL in <value>
    Then it should be found once, at the path <path>, with "<message>"

    Examples:
      | where                    | value                                                   | path                    | message                                           |
      | the value itself         | "a\u0000b"                                              | []                      | Must not contain the NUL character (U+0000)       |
      | a field                  | {"code":"zz","displayNameNative":"a\u0000b"}            | ["displayNameNative"]   | Must not contain the NUL character (U+0000)       |
      | a field of a list item   | {"segments":[{"text":"x"},{"text":"\u0000"}]}           | ["segments",1,"text"]   | Must not contain the NUL character (U+0000)       |
      | an item of a list        | {"tags":["a","b\u0000"]}                                | ["tags",1]              | Must not contain the NUL character (U+0000)       |
      | a key                    | {"rules":{"a\u0000":1}}                                 | ["rules"]               | A key must not contain the NUL character (U+0000) |
      | a key of the value       | {"a\u0000":"b"}                                         | []                      | A key must not contain the NUL character (U+0000) |

  Scenario Outline: Text without a NUL passes, other control characters included
    When I look for NUL in <value>
    Then nothing should be found

    Examples:
      | what                                | value                                                         |
      | other control characters            | {"text":"tab\u0009, line feed\u000a, \u0001 and \u001f"}      |
      | the escape written out              | {"text":"%00 is three characters, \\\\u0000 is six"}          |
      | values that are not text            | [1, true, null, 2.5, {"a":[]}]                                |
      | an empty string                     | ""                                                            |

  Scenario: Every place is named in document order, up to 20
    When I look for NUL in a list of 25 strings that each hold one
    Then it should be found at 20 places, the first at the path [0] and the last at the path [19]

  Scenario: A value nested 100000 levels deep is checked without running out of stack
    When I look for NUL in a value nested 100000 levels deep that holds one at the bottom
    Then it should be found once, 100000 levels deep

  Scenario Outline: The URL path is refused only when it holds an escaped NUL
    When the request "<url>" goes through the NUL check
    Then it should be <outcome>

    Examples:
      | url                            | outcome                  |
      | /api/library/snapshots/%00     | refused for the URL path |
      | /api/library/snapshots/a%00b   | refused for the URL path |
      | /api/languages/%2500           | let through              |
      | /api/languages/en?note=%2500   | let through              |
