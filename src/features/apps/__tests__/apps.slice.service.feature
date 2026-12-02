Feature: Document slices for the gameplay data tools (CLT-158, PIN P2)
  `app_contents_get` returns the value a JSON pointer names whole when its compact JSON fits in the limit; above it, no
  data, an outline of its children (the first 1,000, each with its pointer, key, type, size and, for a container, how
  many children it has) and a hint naming the next call.

  Scenario: A value that fits is returned whole, with its type and size
    Given the document {"title":"Fëed","Levels":[{"n":1},{"n":2}]}
    When I slice "/title" with a limit of 100 bytes
    Then the slice is whole with the data "Fëed", the type "string" and 7 bytes

  Scenario: A value of exactly the limit is still returned whole
    Given the document {"Levels":[{"n":1},{"n":2}]}
    When I slice "/Levels" with a limit of 17 bytes
    Then the slice is whole with the data [{"n":1},{"n":2}], the type "array" and 17 bytes

  Scenario: Above the limit, the outline gives each child its escaped pointer, key, type, size and count
    Given the document {"a/b":{"x":1,"y":2},"m~n":[1,2,3],"s":"text","nothing":null,"yes":true,"n":12}
    When I slice "" with a limit of 20 bytes
    Then the slice is truncated with 6 children
    And the outline is [{"path":"/a~1b","key":"a/b","type":"object","bytes":13,"count":2},{"path":"/m~0n","key":"m~n","type":"array","bytes":7,"count":3},{"path":"/s","key":"s","type":"string","bytes":6},{"path":"/nothing","key":"nothing","type":"null","bytes":4},{"path":"/yes","key":"yes","type":"boolean","bytes":4},{"path":"/n","key":"n","type":"number","bytes":2}]
    And the hint includes "The whole document is 79 bytes, above the 20-byte limit, so data is left out"
    And the hint includes "(for example \"/a~1b\")"

  Scenario: An array's outline uses indices, and the hint names the value read
    Given the document {"Levels":[{"n":10},{"n":20}]}
    When I slice "/Levels" with a limit of 5 bytes
    Then the slice is truncated with 2 children
    And the outline is [{"path":"/Levels/0","key":"0","type":"object","bytes":8,"count":1},{"path":"/Levels/1","key":"1","type":"object","bytes":8,"count":1}]
    And the hint includes "The value at \"/Levels\" is 19 bytes"

  Scenario: An outline lists at most 1,000 children and says how many there are
    Given a document whose "items" is an array of 1500 numbers
    When I slice "/items" with a limit of 100 bytes
    Then the slice is truncated with 1500 children
    And the outline has 1000 entries, the last one "/items/999"
    And the hint includes "The outline lists the first 1000 of 1500 items; any other one can be read by its index (0 to 1499)"

  Scenario: An object's keys past the first 1,000 can't be listed, and the hint says so (T008)
    Given a document whose "words" is an object of 1500 keys
    When I slice "/words" with a limit of 100 bytes
    Then the slice is truncated with 1500 children
    And the outline has 1000 entries, the last one "/words/w999"
    And the hint includes "The outline lists the first 1000 of 1500 keys; the other keys can't be listed through MCP"

  Scenario: A single value above the limit has nothing to outline
    Given the document {"story":"once upon a time"}
    When I slice "/story" with a limit of 5 bytes
    Then the slice is truncated with 0 children
    And the hint includes "It is a single string with no parts to read one at a time"

  Scenario: The hint names the tool that reads the value
    Given the document {"Levels":[{"n":10},{"n":20}]}
    When I slice "/Levels" with a limit of 5 bytes for "app_contents_prepare_version"
    Then the slice is truncated with 2 children
    And the hint includes "Call app_contents_prepare_version again with path set to one of the outline's paths"

  Scenario: A path change replaces a value that is there, in a copy (PIN P5)
    Given the document {"Levels":[{"n":10},{"n":20}]}
    When I replace "/Levels/1/n" with 30
    Then the replaced document is {"Levels":[{"n":10},{"n":30}]}

  Scenario: A path change that names nothing is NOT_FOUND: it never adds
    Given the document {"Levels":[{"n":10}]}
    When I replace "/Levels/1" with {"n":20}
    Then the slice is refused as not found with a message that includes "No value at \"/Levels/1\""

  Scenario: A pointer that names nothing is NOT_FOUND with the next step
    Given the document {"Levels":[]}
    When I slice "/Levels/0" with a limit of 100 bytes
    Then the slice is refused as not found with a message that includes "No value at \"/Levels/0\""
