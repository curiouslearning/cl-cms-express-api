Feature: Schema definitions: the format and its structural checks (spec 017, contract §2, §7.1)
  A definition (`cms-definition/1`) is a field tree with named definitions. Its shape is checked by the definition
  schema (a wrong shape is a 400 with paths into the body); the rules the shape cannot express are problems with a code,
  a severity and `at`, the JSON Pointer of the node in the definition document (and `path`, the instance path, for nodes
  under the root). Unless a scenario says otherwise, a definition is `cms-definition/1` at schema version "1.0.0" with
  an object root and no named definitions.

  # ── Shape ──────────────────────────────────────────────────────────────────────────────────────────────────────

  Scenario: Every node type parses
    Given a definition whose root has the fields:
      """
      [
        { "key": "s", "required": true, "node": { "type": "string", "title": "S", "description": "A string", "minLength": 1, "maxLength": 9, "pattern": "^a", "default": "ab", "pickFrom": ["grapheme", "word", "audio"] } },
        { "key": "i", "node": { "type": "integer", "minimum": 0, "maximum": 10, "default": 3 } },
        { "key": "n", "node": { "type": "number", "minimum": -1.5, "maximum": 2.5, "default": 0.5 } },
        { "key": "b", "node": { "type": "boolean", "default": true } },
        { "key": "e", "node": { "type": "enum", "values": ["a", 1, true], "default": 1 } },
        { "key": "o", "node": { "type": "object", "fields": [] } },
        { "key": "m", "node": { "type": "map", "values": { "type": "string" }, "fields": [{ "key": "Named key", "required": true, "node": { "type": "string" } }] } },
        { "key": "a", "node": { "type": "array", "items": { "type": "integer" }, "minItems": 0, "maxItems": 3 } },
        { "key": "r", "node": { "type": "reference", "to": ["grapheme", "word", "sound"] } },
        { "key": "u", "node": { "type": "union", "options": [{ "type": "string", "minLength": 1 }, { "type": "number", "minimum": 0 }, { "type": "integer" }, { "type": "boolean" }], "default": "x" } },
        { "key": "d", "node": { "type": "ref", "definition": "thing", "title": "Thing here", "pickFrom": ["audio"] } },
        { "key": "w", "node": { "type": "raw", "schema": { "type": "string", "format": "email" } } }
      ]
      """
    And the named definitions:
      """
      { "thing": { "type": "string" } }
      """
    When I parse the definition
    Then it should parse
    And the parsed field "i" should not be required
    When I check its structure
    Then there should be no problems

  Scenario: A map root, and a map without named fields
    Given the definition:
      """
      { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "map", "values": { "type": "boolean" } } }
      """
    When I parse the definition
    Then it should parse
    And the parsed root should have 0 fields and no named definitions

  Scenario Outline: A wrong shape is refused with the path of the problem
    Given the definition:
      """
      <definition>
      """
    When I parse the definition
    Then it should be refused at "<path>"

    Examples:
      | definition                                                                                                                                                                                                 | path                              |
      | { "format": "cms-definition/2", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [] } }                                                                                                     | format                            |
      | { "format": "cms-definition/1", "root": { "type": "object", "fields": [] } }                                                                                                                               | schemaVersion                     |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "string" } }                                                                                                                   | root.type                         |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [] }, "extra": 1 }                                                                                         | (root)                            |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "date" } }] } }                                                           | root.fields.0.node.type           |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "node": { "type": "string" } }] } }                                                                     | root.fields.0.key                 |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "string", "minLength": "1" } }] } }                                       | root.fields.0.node.minLength      |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "string", "colour": "red" } }] } }                                        | root.fields.0.node                |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "ref", "definition": "x", "default": "y" } }] } }                         | root.fields.0.node                |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "union", "options": [{ "type": "object" }, { "type": "string" }] } }] } } | root.fields.0.node.options.0.type |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "string", "title": "" } }] } }                                            | root.fields.0.node.title          |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "string", "title": "{{201 characters}}" } }] } } | root.fields.0.node.title |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "string", "description": "{{2001 characters}}" } }] } } | root.fields.0.node.description |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "title": "{{201 characters}}", "fields": [] } } | root.title |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "description": "{{2001 characters}}", "fields": [] } } | root.description |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [] }, "definitions": { "x": { "type": "integer", "title": "{{201 characters}}" } } } | definitions.x.title |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [] }, "definitions": { "x": { "type": "ref", "definition": "y", "description": "{{2001 characters}}" } } } | definitions.x.description |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "array", "items": { "type": "string" }, "minItems": -1 } }] } }           | root.fields.0.node.minItems       |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [{ "key": "a", "node": { "type": "string", "pickFrom": ["image"] } }] } }                                  | root.fields.0.node.pickFrom.0     |
      | { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "fields": [] }, "definitions": { "x": { "type": "raw" } } }                                                          | definitions.x.schema              |

  Scenario: Titles up to 200 characters and descriptions up to 2,000 are accepted (FR-018)
    Given the definition:
      """
      { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "object", "title": "{{200 characters}}", "description": "{{2000 characters}}", "fields": [{ "key": "a", "node": { "type": "string", "title": "{{200 characters}}", "description": "{{2000 characters}}" } }] } }
      """
    When I parse the definition
    Then it should parse

  # ── Rules (one scenario per code) ──────────────────────────────────────────────────────────────────────────────

  Scenario: KEY_DUPLICATE names the second use of a key
    Given a definition whose root has the fields:
      """
      [{ "key": "title", "node": { "type": "string" } }, { "key": "title", "node": { "type": "integer" } }]
      """
    When I check its structure
    Then the problems should be:
      | code          | severity | path   | at             |
      | KEY_DUPLICATE | error    | /title | /root/fields/1 |

  Scenario: KEY_INVALID for an empty key, a key over 200 characters and a control character; spaces and any casing are fine
    Given a definition whose root has the fields:
      """
      [
        { "key": "", "node": { "type": "string" } },
        { "key": "{{201 characters}}", "node": { "type": "string" } },
        { "key": "tab\there", "node": { "type": "string" } },
        { "key": "del\u007f", "node": { "type": "string" } },
        { "key": "Select your player", "node": { "type": "string" } },
        { "key": "RightToLeft", "node": { "type": "string" } },
        { "key": "{{200 characters}}", "node": { "type": "string" } }
      ]
      """
    When I check its structure
    Then the problem codes should be "KEY_INVALID, KEY_INVALID, KEY_INVALID, KEY_INVALID"
    And the problems should be at "/root/fields/0, /root/fields/1, /root/fields/2, /root/fields/3"

  Scenario: DEFINITION_NAME_INVALID for a name the format does not allow, including the reserved cms- prefix
    Given a definition whose root has the fields:
      """
      [{ "key": "a", "node": { "type": "ref", "definition": "cms-grapheme" } }, { "key": "b", "node": { "type": "ref", "definition": "9lives" } }, { "key": "c", "node": { "type": "ref", "definition": "Good_name1" } }]
      """
    And the named definitions:
      """
      { "cms-grapheme": { "type": "string" }, "9lives": { "type": "string" }, "Good_name1": { "type": "string" } }
      """
    When I check its structure
    Then the problems should be:
      | code                    | severity | path | at                        |
      | DEFINITION_NAME_INVALID | error    |      | /definitions/cms-grapheme |
      | DEFINITION_NAME_INVALID | error    |      | /definitions/9lives       |

  Scenario: DEFINITION_UNKNOWN for a ref and for a raw $ref to a missing definition
    Given a definition whose root has the fields:
      """
      [{ "key": "a", "node": { "type": "ref", "definition": "missing" } }, { "key": "b", "node": { "type": "raw", "schema": { "anyOf": [{ "$ref": "#/$defs/gone" }, { "type": "null" }] } } }]
      """
    When I check its structure
    Then the problems should be:
      | code               | severity | path | at                                 |
      | DEFINITION_UNKNOWN | error    | /a   | /root/fields/0/node                |
      | DEFINITION_UNKNOWN | error    | /b   | /root/fields/1/node/schema/anyOf/0 |

  Scenario: RANGE_INVALID for each min/max pair, also inside a union option
    Given a definition whose root has the fields:
      """
      [
        { "key": "s", "node": { "type": "string", "minLength": 5, "maxLength": 4 } },
        { "key": "i", "node": { "type": "integer", "minimum": 2, "maximum": 1 } },
        { "key": "n", "node": { "type": "number", "minimum": 0.5, "maximum": 0.25 } },
        { "key": "a", "node": { "type": "array", "items": { "type": "string" }, "minItems": 3, "maxItems": 2 } },
        { "key": "u", "node": { "type": "union", "options": [{ "type": "string", "minLength": 2, "maxLength": 1 }, { "type": "integer", "minimum": 1, "maximum": 0 }] } },
        { "key": "ok", "node": { "type": "string", "minLength": 3, "maxLength": 3 } }
      ]
      """
    When I check its structure
    Then the problems should be:
      | code          | severity | path | at                            |
      | RANGE_INVALID | error    | /s   | /root/fields/0/node           |
      | RANGE_INVALID | error    | /i   | /root/fields/1/node           |
      | RANGE_INVALID | error    | /n   | /root/fields/2/node           |
      | RANGE_INVALID | error    | /a   | /root/fields/3/node           |
      | RANGE_INVALID | error    | /u   | /root/fields/4/node/options/0 |
      | RANGE_INVALID | error    | /u   | /root/fields/4/node/options/1 |

  Scenario: ENUM_INVALID for no values, duplicate values and over 500 values
    Given a definition whose root has the fields:
      """
      [{ "key": "none", "node": { "type": "enum", "values": [] } }, { "key": "twice", "node": { "type": "enum", "values": ["a", 1, "a"] } }, { "key": "many", "node": { "type": "enum", "values": "{{501 values}}" } }, { "key": "max", "node": { "type": "enum", "values": "{{500 values}}" } }]
      """
    When I check its structure
    Then the problem codes should be "ENUM_INVALID, ENUM_INVALID, ENUM_INVALID"
    And the problems should be at "/root/fields/0/node, /root/fields/1/node, /root/fields/2/node"

  Scenario: UNION_INVALID for fewer than 2 or more than 4 options, and for duplicate option types
    Given a definition whose root has the fields:
      """
      [
        { "key": "one", "node": { "type": "union", "options": [{ "type": "string" }] } },
        { "key": "five", "node": { "type": "union", "options": [{ "type": "string" }, { "type": "integer" }, { "type": "number" }, { "type": "boolean" }, { "type": "string" }] } },
        { "key": "same", "node": { "type": "union", "options": [{ "type": "string" }, { "type": "string", "minLength": 1 }] } }
      ]
      """
    When I check its structure
    Then the problem codes should be "UNION_INVALID, UNION_INVALID, UNION_INVALID, UNION_INVALID"
    And the problems should be at "/root/fields/0/node, /root/fields/1/node, /root/fields/1/node, /root/fields/2/node"

  Scenario Outline: REFERENCE_TYPES_INVALID for no kind, a duplicate kind or an unknown kind
    Given a definition whose root has the fields:
      """
      [{ "key": "r", "node": { "type": "reference", "to": <to> } }]
      """
    When I check its structure
    Then the problem codes should be "REFERENCE_TYPES_INVALID"

    Examples:
      | to                       |
      | []                       |
      | ["grapheme", "grapheme"] |
      | ["phoneme"]              |
      | ["ui_text"]              |
      | ["sentence", "sentence"] |

  Scenario: An unknown kind's message names the five allowed kinds (Git Issue #114)
    Given a definition whose root has the fields:
      """
      [{ "key": "r", "node": { "type": "reference", "to": ["ui_text"] } }]
      """
    When I check its structure
    Then the first problem's message should be "Unknown reference kind \"ui_text\" (allowed: grapheme, word, sound, syllable, sentence)"

  Scenario Outline: Every combination of grapheme, word, sound, syllable and sentence is a valid reference
    Given a definition whose root has the fields:
      """
      [{ "key": "r", "node": { "type": "reference", "to": <to> } }]
      """
    When I check its structure
    Then there should be no problems

    Examples:
      | to                            |
      | ["grapheme"]                  |
      | ["word"]                      |
      | ["sound"]                     |
      | ["grapheme", "word"]          |
      | ["sound", "grapheme"]         |
      | ["word", "sound"]             |
      | ["sound", "word", "grapheme"] |
      | ["syllable"]                  |
      | ["sentence"]                  |
      | ["sentence", "syllable"]      |
      | ["sentence", "word", "grapheme", "syllable", "sound"] |

  Scenario: PICK_FROM_INVALID for an empty or repeated list, and on a ref whose definition is not a string
    Given a definition whose root has the fields:
      """
      [
        { "key": "empty", "node": { "type": "string", "pickFrom": [] } },
        { "key": "twice", "node": { "type": "string", "pickFrom": ["word", "word"] } },
        { "key": "notString", "node": { "type": "ref", "definition": "count", "pickFrom": ["audio"] } },
        { "key": "viaRef", "node": { "type": "ref", "definition": "alias", "pickFrom": ["audio"] } }
      ]
      """
    And the named definitions:
      """
      { "count": { "type": "integer" }, "alias": { "type": "ref", "definition": "url" }, "url": { "type": "string" } }
      """
    When I check its structure
    Then the problems should be:
      | code              | severity | path       | at                  |
      | PICK_FROM_INVALID | error    | /empty     | /root/fields/0/node |
      | PICK_FROM_INVALID | error    | /twice     | /root/fields/1/node |
      | PICK_FROM_INVALID | error    | /notString | /root/fields/2/node |

  Scenario Outline: SCHEMA_VERSION_INVALID for a version that is not a semantic version
    Given a definition at the schema version "<version>"
    When I check its structure
    Then the problem codes should be "<codes>"

    Examples:
      | version          | codes                  |
      |                  | SCHEMA_VERSION_INVALID |
      | 2.1              | SCHEMA_VERSION_INVALID |
      | v2.1.0           | SCHEMA_VERSION_INVALID |
      | 01.0.0           | SCHEMA_VERSION_INVALID |
      | 2.1.0+build      | SCHEMA_VERSION_INVALID |
      | 2.1.0            |                        |
      | 3.0.0-rc.1       |                        |
      | 10.20.30-alpha-2 |                        |

  Scenario: TOO_LARGE for 5,001 nodes, not for 5,000
    Given a definition whose root has 4999 string fields
    When I check its structure
    Then there should be no problems
    Given a definition whose root has 5000 string fields
    When I check its structure
    Then the problem codes should be "TOO_LARGE"

  Scenario: TOO_LARGE for 201 named definitions, not for 200
    Given a definition with 200 named string definitions, each used by a field
    When I check its structure
    Then there should be no problems
    Given a definition with 201 named string definitions, each used by a field
    When I check its structure
    Then the problem codes should be "TOO_LARGE"

  Scenario: DEFINITION_UNUSED warns about a definition no field reaches, also through a raw $ref
    Given a definition whose root has the fields:
      """
      [{ "key": "a", "node": { "type": "ref", "definition": "used" } }, { "key": "b", "node": { "type": "raw", "schema": { "$ref": "#/$defs/viaRaw" } } }]
      """
    And the named definitions:
      """
      { "used": { "type": "array", "items": { "type": "ref", "definition": "nested" } }, "nested": { "type": "string" }, "viaRaw": { "type": "string" }, "orphan": { "type": "ref", "definition": "orphanChild" }, "orphanChild": { "type": "string" } }
      """
    When I check its structure
    Then the problems should be:
      | code              | severity | path | at                       |
      | DEFINITION_UNUSED | warning  |      | /definitions/orphan      |
      | DEFINITION_UNUSED | warning  |      | /definitions/orphanChild |

  Scenario: Problems inside named definitions have no instance path; under a map and an array they do, escaped
    Given a definition whose root has the fields:
      """
      [{ "key": "a/b~c", "node": { "type": "map", "values": { "type": "array", "items": { "type": "string", "minLength": 2, "maxLength": 1 } } } }, { "key": "x", "node": { "type": "ref", "definition": "bad" } }]
      """
    And the named definitions:
      """
      { "bad": { "type": "integer", "minimum": 2, "maximum": 1 } }
      """
    When I check its structure
    Then the problems should be:
      | code          | severity | path           | at                               |
      | RANGE_INVALID | error    | /a~1b~0c/{}/[] | /root/fields/0/node/values/items |
      | RANGE_INVALID | error    |                | /definitions/bad                 |
