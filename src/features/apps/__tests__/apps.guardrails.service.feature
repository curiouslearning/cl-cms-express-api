Feature: Depth guardrails of schema definitions (spec 017, contract §3.1, §3.2)
  The root is depth 1; entering an object, map or array adds 1; a ref adds nothing and its definition is measured
  where it is used; references, unions and primitives are leaves. Containers at depth 4 or more are warned about
  (`NESTING_DEEP`), a list of objects inside another list of objects is strongly warned about (`NESTED_OBJECT_LISTS`),
  containers at depth 9 or more are errors (`DEPTH_EXCEEDED`), and a definition reached again while expanding itself
  is an error (`DEFINITION_CYCLE`). Problems come in pre-order with `path` (`[]` any item, `{}` any other map key,
  `~0`/`~1` escaping) and `at` (the node in the definition document).

  Scenario: Objects, maps and arrays add a level; refs, references and unions do not
    Given a definition whose root has the fields:
      """
      [{ "key": "a", "node": { "type": "map", "values": { "type": "array", "items": { "type": "ref", "definition": "box" } } } },
       { "key": "leaf", "node": { "type": "union", "options": [{ "type": "string" }, { "type": "integer" }] } },
       { "key": "pick", "node": { "type": "reference", "to": ["grapheme"] } }]
      """
    And the named definitions:
      """
      { "box": { "type": "object", "fields": [{ "key": "r", "node": { "type": "reference", "to": ["word"] } }, { "key": "deeper", "node": { "type": "object", "fields": [] } }] } }
      """
    When I analyse its depth
    Then the depth problems should be:
      | code         | severity | path            | at                             | depth |
      | NESTING_DEEP | warning  | /a/{}/[]        | /definitions/box               | 4     |
      | NESTING_DEEP | warning  | /a/{}/[]/deeper | /definitions/box/fields/1/node | 5     |

  Scenario: A definition used at two places is measured at each, with the same `at`
    Given a definition whose root has the fields:
      """
      [{ "key": "shallow", "node": { "type": "ref", "definition": "pair" } },
       { "key": "x", "node": { "type": "object", "fields": [{ "key": "y", "node": { "type": "object", "fields": [{ "key": "deep", "node": { "type": "ref", "definition": "pair" } }] } }] } }]
      """
    And the named definitions:
      """
      { "pair": { "type": "object", "fields": [{ "key": "inner", "node": { "type": "array", "items": { "type": "string" } } }] } }
      """
    When I analyse its depth
    Then the depth problems should be:
      | code         | severity | path            | at                              | depth |
      | NESTING_DEEP | warning  | /x/y/deep       | /definitions/pair               | 4     |
      | NESTING_DEEP | warning  | /x/y/deep/inner | /definitions/pair/fields/0/node | 5     |

  Scenario: DEPTH_EXCEEDED for a container at depth 9, every NESTING_DEEP from depth 4, and no error at depth 8
    Given a definition nesting objects 8 deep
    When I analyse its depth
    Then the depth problem codes should be "NESTING_DEEP, NESTING_DEEP, NESTING_DEEP, NESTING_DEEP, NESTING_DEEP"
    Given a definition nesting objects 9 deep
    When I analyse its depth
    Then the depth problem codes should be "NESTING_DEEP, NESTING_DEEP, NESTING_DEEP, NESTING_DEEP, NESTING_DEEP, NESTING_DEEP, DEPTH_EXCEEDED"
    And the last depth problem should be "DEPTH_EXCEEDED" at "/o2/o3/o4/o5/o6/o7/o8/o9" with depth 9

  Scenario: NESTED_OBJECT_LISTS for an inner list of objects, through refs and maps; lists of primitives are fine
    Given a definition whose root has the fields:
      """
      [{ "key": "levels", "node": { "type": "array", "items": { "type": "ref", "definition": "level" } } },
       { "key": "tags", "node": { "type": "array", "items": { "type": "array", "items": { "type": "string" } } } }]
      """
    And the named definitions:
      """
      { "level": { "type": "map", "values": { "type": "array", "items": { "type": "ref", "definition": "puzzle" } } },
        "puzzle": { "type": "object", "fields": [] } }
      """
    When I analyse its depth
    Then the depth problems should be:
      | code                | severity       | path             | at                        | depth |
      | NESTING_DEEP        | warning        | /levels/[]/{}    | /definitions/level/values | 4     |
      | NESTED_OBJECT_LISTS | strong-warning | /levels/[]/{}    | /definitions/level/values | 4     |
      | NESTING_DEEP        | warning        | /levels/[]/{}/[] | /definitions/puzzle       | 5     |

  Scenario: DEFINITION_CYCLE, direct and indirect, at the use that closes it
    Given a definition whose root has the fields:
      """
      [{ "key": "self", "node": { "type": "ref", "definition": "tree" } }, { "key": "pair", "node": { "type": "ref", "definition": "ping" } }]
      """
    And the named definitions:
      """
      { "tree": { "type": "array", "items": { "type": "ref", "definition": "tree" } },
        "ping": { "type": "object", "fields": [{ "key": "next", "node": { "type": "ref", "definition": "pong" } }] },
        "pong": { "type": "object", "fields": [{ "key": "back", "node": { "type": "ref", "definition": "ping" } }] } }
      """
    When I analyse its depth
    Then the depth problems should be:
      | code             | severity | path            | at                              | depth |
      | DEFINITION_CYCLE | error    | /self/[]        | /definitions/tree/items         |       |
      | DEFINITION_CYCLE | error    | /pair/next/back | /definitions/pong/fields/0/node |       |

  Scenario: Raw fragments count structurally: properties and items add a level, anyOf and a local $ref do not
    Given a definition whose root has the fields:
      """
      [{ "key": "r", "node": { "type": "raw", "schema": { "type": "object", "properties": { "list": { "type": "array", "items": { "anyOf": [{ "$ref": "#/$defs/thing" }, { "type": "null" }] } } } } } }]
      """
    And the named definitions:
      """
      { "thing": { "type": "object", "fields": [{ "key": "inner", "node": { "type": "object", "fields": [] } }] } }
      """
    When I analyse its depth
    Then the depth problems should be:
      | code         | severity | path             | at                               | depth |
      | NESTING_DEEP | warning  | /r/list/[]       | /definitions/thing               | 4     |
      | NESTING_DEEP | warning  | /r/list/[]/inner | /definitions/thing/fields/0/node | 5     |

  Scenario: Raw maps (additionalProperties, patternProperties) and prefixItems add a level too
    Given a definition whose root has the fields:
      """
      [{ "key": "m", "node": { "type": "raw", "schema": { "additionalProperties": { "patternProperties": { "^x": { "prefixItems": [{ "type": "object" }] } } } } } }]
      """
    When I analyse its depth
    Then the depth problems should be:
      | code         | severity | path        | at                                                                                 | depth |
      | NESTING_DEEP | warning  | /m/{}/{}    | /root/fields/0/node/schema/additionalProperties/patternProperties/^x               | 4     |
      | NESTING_DEEP | warning  | /m/{}/{}/[] | /root/fields/0/node/schema/additionalProperties/patternProperties/^x/prefixItems/0 | 5     |

  Scenario: Paths escape ~ and / in keys
    Given a definition whose root has the fields:
      """
      [{ "key": "a/b", "node": { "type": "object", "fields": [{ "key": "c~d", "node": { "type": "object", "fields": [{ "key": "e f", "node": { "type": "array", "items": { "type": "string" } } }] } }] } }]
      """
    When I analyse its depth
    Then the depth problems should be:
      | code         | severity | path           | at                                              | depth |
      | NESTING_DEEP | warning  | /a~1b/c~0d/e f | /root/fields/0/node/fields/0/node/fields/0/node | 4     |

  Scenario: A definition that expands past the budget stops the walk with TOO_LARGE
    Given a definition where each of 10 definitions uses the next one 4 times
    When I analyse its depth with a budget of 1000 nodes
    Then the depth problem codes should end with "TOO_LARGE"
