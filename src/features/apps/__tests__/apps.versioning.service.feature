Feature: Schema version numbers and the version suggestion (spec 017, contract §3.4)
  Versions follow semantic-version precedence. The CMS suggests the next version by comparing a definition with the
  app's latest version: both are expanded (refs replaced where used), nodes are paired by instance path (fields by
  key), and each difference is a breaking change (next major), an additive one (next minor) or, when nothing else
  differs but the definitions do, an annotation (next patch). Unless a scenario says otherwise, each field below is in
  an object root, the latest version is "1.4.2" and the next definition is at "9.9.9".

  # ── Precedence ─────────────────────────────────────────────────────────────────────────────────────────────────

  Scenario Outline: Semantic-version precedence
    Then "<greater>" should be greater than "<smaller>"

    Examples:
      | greater          | smaller       |
      | 1.10.0           | 1.9.0         |
      | 2.0.0            | 1.99.99       |
      | 2.0.0            | 2.0.0-rc.1    |
      | 2.0.0-rc.10      | 2.0.0-rc.9    |
      | 2.0.0-beta       | 2.0.0-alpha   |
      | 2.0.0-alpha.1    | 2.0.0-alpha   |
      | 2.0.0-alpha.beta | 2.0.0-alpha.1 |
      | 1.0.1            | 1.0.0         |

  Scenario: Equal versions have equal precedence
    Then "3.0.0" should equal "3.0.0" in precedence

  # ── The suggestion ─────────────────────────────────────────────────────────────────────────────────────────────

  Scenario: An app without a version gets 1.0.0
    Given no latest version
    And the next definition has the fields [{"key":"a","node":{"type":"string"}}]
    When I suggest a version
    Then the suggestion should be "initial" "1.0.0" from no version
    And the suggestion should name its baseline "latest"

  Scenario: Equal definitions suggest the latest version itself, whatever the next one's version string
    Given the latest version "2.1.0" has the fields [{"key":"a","node":{"type":"string"}}]
    And the next definition has the fields [{"key":"a","node":{"type":"string"}}]
    When I suggest a version
    Then the suggestion should be "none" "2.1.0" from "2.1.0"

  Scenario Outline: Each breaking change suggests the next major
    Given the latest version "1.4.2" has the fields <before>
    And the next definition has the fields <after>
    When I suggest a version
    Then the suggestion should be "major" "2.0.0" from "1.4.2"
    And the breaking changes should be "<breaking>"
    And the additive changes should be "<additive>"

    Examples:
      | before                                                                                              | after                                                                                               | breaking               | additive             |
      | [{"key":"a","node":{"type":"string"}},{"key":"b","node":{"type":"string"}}]                         | [{"key":"a","node":{"type":"string"}}]                                                              | FIELD_REMOVED          |                      |
      | [{"key":"b","node":{"type":"string"}}]                                                              | [{"key":"c","node":{"type":"string"}}]                                                              | FIELD_REMOVED          | OPTIONAL_FIELD_ADDED |
      | [{"key":"a","node":{"type":"string"}}]                                                              | [{"key":"a","required":true,"node":{"type":"string"}}]                                              | FIELD_NOW_REQUIRED     |                      |
      | []                                                                                                  | [{"key":"a","required":true,"node":{"type":"string"}}]                                              | REQUIRED_FIELD_ADDED   |                      |
      | [{"key":"a","node":{"type":"string"}}]                                                              | [{"key":"a","node":{"type":"integer"}}]                                                             | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"number"}}]                                                              | [{"key":"a","node":{"type":"integer"}}]                                                             | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"boolean"}}]                                                             | [{"key":"a","node":{"type":"string"}}]                                                              | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"union","options":[{"type":"string"},{"type":"number"}]}}]               | [{"key":"a","node":{"type":"string"}}]                                                              | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"array","items":{"type":"string"}}}]                                     | [{"key":"a","node":{"type":"object","fields":[]}}]                                                  | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"enum","values":["x",1]}}]                                               | [{"key":"a","node":{"type":"string"}}]                                                              | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"enum","values":["x","y"]}}]                                             | [{"key":"a","node":{"type":"string","minLength":1}}]                                                | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"string"}}]                                                              | [{"key":"a","node":{"type":"reference","to":["grapheme"]}}]                                         | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"reference","to":["word"]}}]                                             | [{"key":"a","node":{"type":"string"}}]                                                              | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"integer","minimum":1}}]                                                 | [{"key":"a","node":{"type":"union","options":[{"type":"integer","minimum":2},{"type":"string"}]}}]  | TYPE_CHANGED           |                      |
      | [{"key":"a","node":{"type":"map","values":{"type":"string"}}}]                                      | [{"key":"a","node":{"type":"object","fields":[]}}]                                                  | MAP_CLOSED             |                      |
      | [{"key":"a","node":{"type":"string"}}]                                                              | [{"key":"a","node":{"type":"string","minLength":1}}]                                                | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"string","minLength":1}}]                                                | [{"key":"a","node":{"type":"string","minLength":2}}]                                                | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"string"}}]                                                              | [{"key":"a","node":{"type":"string","maxLength":9}}]                                                | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"string","maxLength":9}}]                                                | [{"key":"a","node":{"type":"string","maxLength":8}}]                                                | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"integer"}}]                                                             | [{"key":"a","node":{"type":"integer","minimum":0}}]                                                 | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"number","minimum":0}}]                                                  | [{"key":"a","node":{"type":"number","minimum":0.5}}]                                                | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"integer"}}]                                                             | [{"key":"a","node":{"type":"integer","maximum":5}}]                                                 | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"number","maximum":5}}]                                                  | [{"key":"a","node":{"type":"number","maximum":4}}]                                                  | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"array","items":{"type":"string"}}}]                                     | [{"key":"a","node":{"type":"array","items":{"type":"string"},"minItems":1}}]                        | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"array","items":{"type":"string"},"maxItems":3}}]                        | [{"key":"a","node":{"type":"array","items":{"type":"string"},"maxItems":2}}]                        | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"union","options":[{"type":"string","minLength":1},{"type":"number"}]}}] | [{"key":"a","node":{"type":"union","options":[{"type":"string","minLength":2},{"type":"number"}]}}] | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"union","options":[{"type":"string"},{"type":"integer","maximum":9}]}}]  | [{"key":"a","node":{"type":"union","options":[{"type":"string"},{"type":"integer","maximum":8}]}}]  | CONSTRAINT_TIGHTENED   |                      |
      | [{"key":"a","node":{"type":"string"}}]                                                              | [{"key":"a","node":{"type":"string","pattern":"^x"}}]                                               | PATTERN_CHANGED        |                      |
      | [{"key":"a","node":{"type":"string","pattern":"^x"}}]                                               | [{"key":"a","node":{"type":"string","pattern":"^y"}}]                                               | PATTERN_CHANGED        |                      |
      | [{"key":"a","node":{"type":"enum","values":["x","y"]}}]                                             | [{"key":"a","node":{"type":"enum","values":["x"]}}]                                                 | ENUM_VALUE_REMOVED     |                      |
      | [{"key":"a","node":{"type":"union","options":[{"type":"string"},{"type":"number"}]}}]               | [{"key":"a","node":{"type":"union","options":[{"type":"string"},{"type":"boolean"}]}}]              | UNION_OPTION_REMOVED   | UNION_OPTION_ADDED   |
      | [{"key":"a","node":{"type":"reference","to":["grapheme","word"]}}]                                  | [{"key":"a","node":{"type":"reference","to":["grapheme"]}}]                                         | REFERENCE_KIND_REMOVED |                      |
      | [{"key":"a","node":{"type":"raw","schema":{"type":"string","format":"email"}}}]                     | [{"key":"a","node":{"type":"raw","schema":{"type":"string","format":"uri"}}}]                       | RAW_CHANGED            |                      |
      | [{"key":"a","node":{"type":"string"}}]                                                              | [{"key":"a","node":{"type":"raw","schema":{"type":"string"}}}]                                      | RAW_CHANGED            |                      |

  Scenario Outline: Each additive change suggests the next minor
    Given the latest version "1.4.2" has the fields <before>
    And the next definition has the fields <after>
    When I suggest a version
    Then the suggestion should be "minor" "1.5.0" from "1.4.2"
    And the breaking changes should be ""
    And the additive changes should be "<additive>"

    Examples:
      | before                                                                                | after                                                                                                    | additive             |
      | []                                                                                    | [{"key":"a","node":{"type":"string"}}]                                                                   | OPTIONAL_FIELD_ADDED |
      | [{"key":"a","required":true,"node":{"type":"string"}}]                                | [{"key":"a","node":{"type":"string"}}]                                                                   | FIELD_NOW_OPTIONAL   |
      | [{"key":"a","node":{"type":"integer"}}]                                               | [{"key":"a","node":{"type":"number"}}]                                                                   | TYPE_WIDENED         |
      | [{"key":"a","node":{"type":"string","minLength":1}}]                                  | [{"key":"a","node":{"type":"union","options":[{"type":"string","minLength":1},{"type":"number"}]}}]      | TYPE_WIDENED         |
      | [{"key":"a","node":{"type":"integer","minimum":0,"maximum":5}}]                       | [{"key":"a","node":{"type":"union","options":[{"type":"integer"},{"type":"string"}]}}]                   | TYPE_WIDENED         |
      | [{"key":"a","node":{"type":"boolean"}}]                                               | [{"key":"a","node":{"type":"union","options":[{"type":"boolean"},{"type":"string"}]}}]                   | TYPE_WIDENED         |
      | [{"key":"a","node":{"type":"enum","values":["x","y"]}}]                               | [{"key":"a","node":{"type":"string"}}]                                                                   | TYPE_WIDENED         |
      | [{"key":"a","node":{"type":"string","minLength":2}}]                                  | [{"key":"a","node":{"type":"string"}}]                                                                   | CONSTRAINT_LOOSENED  |
      | [{"key":"a","node":{"type":"string","minLength":2}}]                                  | [{"key":"a","node":{"type":"string","minLength":1}}]                                                     | CONSTRAINT_LOOSENED  |
      | [{"key":"a","node":{"type":"integer","maximum":5}}]                                   | [{"key":"a","node":{"type":"integer"}}]                                                                  | CONSTRAINT_LOOSENED  |
      | [{"key":"a","node":{"type":"integer","maximum":5}}]                                   | [{"key":"a","node":{"type":"integer","maximum":6}}]                                                      | CONSTRAINT_LOOSENED  |
      | [{"key":"a","node":{"type":"string","pattern":"^x"}}]                                 | [{"key":"a","node":{"type":"string"}}]                                                                   | CONSTRAINT_LOOSENED  |
      | [{"key":"a","node":{"type":"enum","values":["x"]}}]                                   | [{"key":"a","node":{"type":"enum","values":["x","y"]}}]                                                  | ENUM_VALUE_ADDED     |
      | [{"key":"a","node":{"type":"union","options":[{"type":"string"},{"type":"number"}]}}] | [{"key":"a","node":{"type":"union","options":[{"type":"string"},{"type":"number"},{"type":"boolean"}]}}] | UNION_OPTION_ADDED   |
      | [{"key":"a","node":{"type":"reference","to":["grapheme"]}}]                           | [{"key":"a","node":{"type":"reference","to":["grapheme","sound"]}}]                                      | REFERENCE_KIND_ADDED |

  Scenario: object → map with identical fields is TYPE_WIDENED only: minor
    Given the latest version "1.4.2" has the fields [{"key":"m","node":{"type":"object","fields":[{"key":"x","required":true,"node":{"type":"string"}}]}}]
    And the next definition has the fields [{"key":"m","node":{"type":"map","values":{"type":"string"},"fields":[{"key":"x","required":true,"node":{"type":"string"}}]}}]
    When I suggest a version
    Then the suggestion should be "minor" "1.5.0" from "1.4.2"
    And the additive changes should be:
      | code         | path | at                  |
      | TYPE_WIDENED | /m   | /root/fields/0/node |

  Scenario: object → map with a field removed is TYPE_WIDENED plus FIELD_REMOVED: major
    Given the latest version "1.4.2" has the fields [{"key":"m","node":{"type":"object","fields":[{"key":"x","node":{"type":"string"}},{"key":"y","node":{"type":"string"}}]}}]
    And the next definition has the fields [{"key":"m","node":{"type":"map","values":{"type":"string"},"fields":[{"key":"x","node":{"type":"string"}}]}}]
    When I suggest a version
    Then the suggestion should be "major" "2.0.0" from "1.4.2"
    And the breaking changes should be:
      | code          | path | at |
      | FIELD_REMOVED | /m/y |    |
    And the additive changes should be "TYPE_WIDENED"

  Scenario: object → map with a new optional field is TYPE_WIDENED plus OPTIONAL_FIELD_ADDED: minor
    Given the latest version "1.4.2" has the fields [{"key":"m","node":{"type":"object","fields":[{"key":"x","node":{"type":"string"}}]}}]
    And the next definition has the fields [{"key":"m","node":{"type":"map","values":{"type":"string"},"fields":[{"key":"x","node":{"type":"string"}},{"key":"z","node":{"type":"integer"}}]}}]
    When I suggest a version
    Then the suggestion should be "minor" "1.5.0" from "1.4.2"
    And the additive changes should be:
      | code                 | path | at                                |
      | TYPE_WIDENED         | /m   | /root/fields/0/node               |
      | OPTIONAL_FIELD_ADDED | /m/z | /root/fields/0/node/fields/1/node |

  Scenario: map → object is MAP_CLOSED plus its field changes
    Given the latest version "1.4.2" has the fields [{"key":"m","node":{"type":"map","values":{"type":"string"},"fields":[{"key":"x","node":{"type":"string"}}]}}]
    And the next definition has the fields [{"key":"m","node":{"type":"object","fields":[{"key":"x","required":true,"node":{"type":"string"}}]}}]
    When I suggest a version
    Then the suggestion should be "major" "2.0.0" from "1.4.2"
    And the breaking changes should be:
      | code               | path | at                                |
      | MAP_CLOSED         | /m   | /root/fields/0/node               |
      | FIELD_NOW_REQUIRED | /m/x | /root/fields/0/node/fields/0/node |

  Scenario Outline: Annotation-only changes suggest the next patch and list nothing
    Given the latest version "1.4.2" has the fields <before>
    And the next definition has the fields <after>
    When I suggest a version
    Then the suggestion should be "patch" "1.4.3" from "1.4.2"
    And the breaking changes should be ""
    And the additive changes should be ""

    Examples:
      | before                                                                       | after                                                                        |
      | [{"key":"a","node":{"type":"string","title":"A"}}]                           | [{"key":"a","node":{"type":"string","title":"B"}}]                           |
      | [{"key":"a","node":{"type":"string"}}]                                       | [{"key":"a","node":{"type":"string","description":"Now described"}}]         |
      | [{"key":"a","node":{"type":"integer","default":1}}]                          | [{"key":"a","node":{"type":"integer","default":2}}]                          |
      | [{"key":"a","node":{"type":"string"}}]                                       | [{"key":"a","node":{"type":"string","pickFrom":["grapheme"]}}]               |
      | [{"key":"a","node":{"type":"string"}},{"key":"b","node":{"type":"integer"}}] | [{"key":"b","node":{"type":"integer"}},{"key":"a","node":{"type":"string"}}] |

  Scenario: A named definition renamed with an equal expansion is a patch
    Given the latest version "1.4.2" has the fields [{"key":"a","node":{"type":"ref","definition":"old"}}] and the definitions {"old":{"type":"string","minLength":1}}
    And the next definition has the fields [{"key":"a","node":{"type":"ref","definition":"renamed"}}] and the definitions {"renamed":{"type":"string","minLength":1}}
    When I suggest a version
    Then the suggestion should be "patch" "1.4.3" from "1.4.2"

  Scenario Outline: A pre-release latest version is bumped from its base
    Given the latest version "<latest>" has the fields [{"key":"a","node":{"type":"string"}}]
    And the next definition has the fields <after>
    When I suggest a version
    Then the suggestion should be "<bump>" "<suggested>" from "<latest>"

    Examples:
      | latest     | after                                                                       | bump  | suggested |
      | 2.0.0-rc.1 | [{"key":"a","node":{"type":"integer"}}]                                     | major | 3.0.0     |
      | 2.0.0-rc.1 | [{"key":"a","node":{"type":"string","title":"T"}}]                          | patch | 2.0.1     |
      | 2.0.0-rc.1 | [{"key":"a","node":{"type":"string"}},{"key":"b","node":{"type":"string"}}] | minor | 2.1.0     |

  Scenario: Changes come in pre-order of the new definition, then removals; a definition used twice is listed at both paths
    Given the latest version "1.4.2" has the fields [{"key":"gone","node":{"type":"string"}},{"key":"p","node":{"type":"ref","definition":"stone"}},{"key":"list","node":{"type":"array","items":{"type":"ref","definition":"stone"}}}] and the definitions {"stone":{"type":"object","fields":[{"key":"StoneText","required":true,"node":{"type":"string"}},{"key":"old","node":{"type":"string"}}]}}
    And the next definition has the fields [{"key":"p","node":{"type":"ref","definition":"stone"}},{"key":"list","node":{"type":"array","items":{"type":"ref","definition":"stone"}}}] and the definitions {"stone":{"type":"object","fields":[{"key":"StoneText","required":true,"node":{"type":"reference","to":["grapheme"]}}]}}
    When I suggest a version
    Then the breaking changes should be:
      | code          | path               | at                               |
      | TYPE_CHANGED  | /p/StoneText       | /definitions/stone/fields/0/node |
      | TYPE_CHANGED  | /list/[]/StoneText | /definitions/stone/fields/0/node |
      | FIELD_REMOVED | /gone              |                                  |
      | FIELD_REMOVED | /p/old             |                                  |
      | FIELD_REMOVED | /list/[]/old       |                                  |
    And every change should have a message

  Scenario: Map values are compared at {}, array items at []
    Given the latest version "1.4.2" has the fields [{"key":"m","node":{"type":"map","values":{"type":"array","items":{"type":"string"}}}}]
    And the next definition has the fields [{"key":"m","node":{"type":"map","values":{"type":"array","items":{"type":"string","maxLength":3}}}}]
    When I suggest a version
    Then the breaking changes should be:
      | code                 | path     | at                               |
      | CONSTRAINT_TIGHTENED | /m/{}/[] | /root/fields/0/node/values/items |

  Scenario: A comparison past its budget is treated as breaking
    Given the latest version "1.4.2" has the fields [{"key":"a","node":{"type":"string"}},{"key":"b","node":{"type":"string"}}]
    And the next definition has the fields [{"key":"a","node":{"type":"string"}},{"key":"b","node":{"type":"string"}}]
    When I suggest a version with a budget of 2 nodes
    Then the suggestion should be "major" "2.0.0" from "1.4.2"
    And the breaking changes should be "TYPE_CHANGED"

  # ── The chosen version against the suggestion (rule 4) ──────────────────────────────────────────────────────────

  Scenario Outline: A chosen version that bumps less than suggested is warned about
    Given the latest version "3.0.0" has the fields [{"key":"a","node":{"type":"string"}}]
    And the next definition at "<chosen>" has the fields <after>
    When I check the next definition against the latest version
    Then the check warnings should be "<warnings>"
    And the check's suggestion should be "<bump>" "<suggested>"

    Examples:
      | chosen | after                                                                       | warnings                          | bump  | suggested |
      | 3.1.0  | [{"key":"a","node":{"type":"integer"}}]                                     | SCHEMA_VERSION_UNDERSTATES_CHANGE | major | 4.0.0     |
      | 3.0.1  | [{"key":"a","node":{"type":"integer"}}]                                     | SCHEMA_VERSION_UNDERSTATES_CHANGE | major | 4.0.0     |
      | 4.0.0  | [{"key":"a","node":{"type":"integer"}}]                                     |                                   | major | 4.0.0     |
      | 3.0.1  | [{"key":"a","node":{"type":"string"}},{"key":"b","node":{"type":"string"}}] | SCHEMA_VERSION_UNDERSTATES_CHANGE | minor | 3.1.0     |
      | 5.0.0  | [{"key":"a","node":{"type":"string","title":"T"}}]                          |                                   | patch | 3.0.1     |
      | 2.0.0  | [{"key":"a","node":{"type":"integer"}}]                                     |                                   | major | 4.0.0     |
