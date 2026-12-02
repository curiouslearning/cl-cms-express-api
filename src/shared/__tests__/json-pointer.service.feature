Feature: JSON pointers (RFC 6901) for large documents (CLT-158, D16)
  A pointer names one value of a parsed JSON document: "" is the whole document, "/Levels/0" the first level. "~1"
  stands for "/" and "~0" for "~" inside a key. Reading and replacing need a value that is already there: there is no
  "-" (append) segment and nothing is added (PIN P7). The document in these scenarios:
  {"title":"Feed the Monster","Levels":[{"n":1},{"n":2}],"a/b":{"m~n":true},"":0,"empty":[],"nothing":null}

  Background:
    Given the document {"title":"Feed the Monster","Levels":[{"n":1},{"n":2}],"a/b":{"m~n":true},"":0,"empty":[],"nothing":null}

  Scenario Outline: A pointer reads the value it names
    Then the value at "<pointer>" is <value>

    Examples:
      | pointer     | value                                                                                                      |
      |             | {"title":"Feed the Monster","Levels":[{"n":1},{"n":2}],"a/b":{"m~n":true},"":0,"empty":[],"nothing":null} |
      | /title      | "Feed the Monster"                                                                                         |
      | /Levels     | [{"n":1},{"n":2}]                                                                                          |
      | /Levels/0   | {"n":1}                                                                                                    |
      | /Levels/1/n | 2                                                                                                          |
      | /a~1b       | {"m~n":true}                                                                                               |
      | /a~1b/m~0n  | true                                                                                                       |
      | /           | 0                                                                                                          |
      | /nothing    | null                                                                                                       |

  Scenario Outline: Escapes come back as the keys they stand for, "~1" before "~0"
    Then the pointer "<pointer>" has the segments <segments>

    Examples:
      | pointer    | segments       |
      |            | []             |
      | /          | [""]           |
      | /a~1b/m~0n | ["a/b","m~n"]  |
      | /~01       | ["~1"]         |
      | /Levels/0  | ["Levels","0"] |

  Scenario Outline: Keys are escaped on the way back to a pointer
    Then the child of "<base>" named <segment> is "<pointer>"

    Examples:
      | base    | segment | pointer    |
      |         | "title" | /title     |
      | /Levels | 1       | /Levels/1  |
      |         | "a/b"   | /a~1b      |
      | /a~1b   | "m~n"   | /a~1b/m~0n |

  Scenario Outline: A pointer that names no value is refused, saying what is there instead
    When I read the value at "<pointer>"
    Then it is refused as "missing" with a message that includes "<message>"

    Examples:
      | pointer       | message                                                                |
      | /Title        | No value at "/Title": the document has no key "Title"                  |
      | /Levels/2     | the value at "/Levels" is an array of 2 items (its indices are 0 to 1) |
      | /Levels/01    | "01" is not an index of the value at "/Levels", an array               |
      | /Levels/-     | "-" (past the end of an array) is not supported                        |
      | /Levels/first | "first" is not an index of the value at "/Levels"                      |
      | /empty/0      | the value at "/empty" is an array of 0 items (it is empty)             |
      | /title/0      | the value at "/title" is a string, not an object or an array           |
      | /nothing/x    | the value at "/nothing" is null, not an object or an array             |
      | /Levels/0/n/x | the value at "/Levels/0/n" is a number, not an object or an array      |

  Scenario Outline: Only a document's own keys count, never the prototype's
    When I read the value at "<pointer>"
    Then it is refused as "missing" with a message that includes "has no key"

    Examples:
      | pointer                  |
      | /constructor             |
      | /__proto__               |
      | /toString                |
      | /Levels/0/hasOwnProperty |

  Scenario Outline: Text that is not a pointer is refused as malformed
    When I read the value at "<pointer>"
    Then it is refused as "malformed" with a message that includes "<message>"
    And "<pointer>" is not a JSON pointer

    Examples:
      | pointer | message                            |
      | title   | it must be empty or start with "/" |
      | /a~2b   | "~" must be followed by 0 or 1     |
      | /a~     | "~" must be followed by 0 or 1     |
      | #/title | it must be empty or start with "/" |

  Scenario: Replacing a value changes only that value, in a copy
    When I replace the value at "/Levels/1/n" with 7
    Then the new document is {"title":"Feed the Monster","Levels":[{"n":1},{"n":7}],"a/b":{"m~n":true},"":0,"empty":[],"nothing":null}
    And the original document is unchanged
    And the new document shares the untouched value at "/Levels/0" with the original

  Scenario Outline: Any existing value can be replaced, by any JSON value
    When I replace the value at "<pointer>" with <value>
    Then the value at "<pointer>" of the new document is <value>

    Examples:
      | pointer    | value                |
      | /title     | "Feed the Monster 2" |
      | /Levels    | []                   |
      | /Levels/0  | {"n":9,"extra":[1]}  |
      | /a~1b/m~0n | false                |
      | /nothing   | {"now":"something"}  |
      | /          | 1                    |

  Scenario: The empty pointer replaces the whole document
    When I replace the value at "" with {"title":"New"}
    Then the new document is {"title":"New"}
    And the original document is unchanged

  Scenario Outline: Replacing never adds: a missing value is refused as for a read
    When I replace the value at "<pointer>" with 1
    Then it is refused as "missing" with a message that includes "<message>"
    And the original document is unchanged

    Examples:
      | pointer   | message                                |
      | /Title    | the document has no key "Title"        |
      | /Levels/2 | is an array of 2 items                 |
      | /Levels/- | "-" (past the end of an array)         |
      | /title/x  | is a string, not an object or an array |

  Scenario: A key named "__proto__" is replaced as data, never as the prototype
    Given the document parsed from the text {"__proto__":{"polluted":false},"x":1}
    When I replace the value at "/__proto__" with {"polluted":true}
    Then the new document's own key "__proto__" is {"polluted":true}
    And plain objects are not polluted

  Scenario: A malformed pointer is refused before anything is replaced
    When I replace the value at "Levels" with 1
    Then it is refused as "malformed" with a message that includes "it must be empty or start with"
