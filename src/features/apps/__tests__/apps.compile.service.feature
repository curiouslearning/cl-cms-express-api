Feature: Compiling definitions to the authoring and public JSON Schemas (spec 017, contract §5)
  A definition compiles to JSON Schema 2020-12 twice: the authoring schema (the content form and its validation; strict
  references are `{ type, id }` objects marked `x-cms-ref`, picker hints are `x-cms-source`) and the public schema (the
  resolved documents the game receives; references are the reserved `cms-*` definitions, no `x-cms-*` keyword). Keys
  come in a fixed order, so schemas compare byte for byte when serialized as two-space JSON with a final newline.

  # ── Each node (contract §5.1) ───────────────────────────────────────────────────────────────────────────────────

  Scenario Outline: Each node type compiles to its keywords, in the fixed key order
    Given a definition whose root has the field "f" with the node <node>
    When I compile the definition
    Then the authoring property "f" should be exactly <authoring>
    And the public property "f" should be exactly <public>

    Examples:
      | node                                                                                                                                                     | authoring                                                                                                                                           | public                                                                                                               |
      | {"pickFrom":["grapheme"],"default":"ab","pattern":"^a","maxLength":9,"minLength":1,"description":"D","title":"T","type":"string"}                       | {"title":"T","description":"D","type":"string","minLength":1,"maxLength":9,"pattern":"^a","default":"ab","x-cms-source":"grapheme"}                 | {"title":"T","description":"D","type":"string","minLength":1,"maxLength":9,"pattern":"^a","default":"ab"}            |
      | {"type":"string","pickFrom":["grapheme","word"]}                                                                                                         | {"type":"string","x-cms-source":["grapheme","word"]}                                                                                                | {"type":"string"}                                                                                                    |
      | {"default":3,"maximum":10,"minimum":0,"type":"integer"}                                                                                                  | {"type":"integer","minimum":0,"maximum":10,"default":3}                                                                                             | {"type":"integer","minimum":0,"maximum":10,"default":3}                                                              |
      | {"type":"number","minimum":-1.5}                                                                                                                         | {"type":"number","minimum":-1.5}                                                                                                                    | {"type":"number","minimum":-1.5}                                                                                     |
      | {"default":false,"type":"boolean","title":"B"}                                                                                                           | {"title":"B","type":"boolean","default":false}                                                                                                      | {"title":"B","type":"boolean","default":false}                                                                       |
      | {"type":"enum","default":1,"values":["a",1,true]}                                                                                                        | {"enum":["a",1,true],"default":1}                                                                                                                   | {"enum":["a",1,true],"default":1}                                                                                    |
      | {"type":"object","fields":[{"key":"b","node":{"type":"string"}},{"key":"a","required":true,"node":{"type":"integer"}}]}                                   | {"type":"object","required":["a"],"additionalProperties":false,"properties":{"b":{"type":"string"},"a":{"type":"integer"}}}                          | {"type":"object","required":["a"],"additionalProperties":false,"properties":{"b":{"type":"string"},"a":{"type":"integer"}}} |
      | {"type":"object","fields":[]}                                                                                                                            | {"type":"object","additionalProperties":false,"properties":{}}                                                                                      | {"type":"object","additionalProperties":false,"properties":{}}                                                       |
      | {"type":"map","values":{"type":"string"},"fields":[{"key":"Named key","required":true,"node":{"type":"string","title":"N"}}]}                            | {"type":"object","required":["Named key"],"properties":{"Named key":{"title":"N","type":"string"}},"additionalProperties":{"type":"string"}}         | {"type":"object","required":["Named key"],"properties":{"Named key":{"title":"N","type":"string"}},"additionalProperties":{"type":"string"}} |
      | {"type":"map","values":{"type":"boolean"}}                                                                                                               | {"type":"object","additionalProperties":{"type":"boolean"}}                                                                                         | {"type":"object","additionalProperties":{"type":"boolean"}}                                                          |
      | {"maxItems":3,"items":{"type":"string"},"minItems":1,"type":"array"}                                                                                     | {"type":"array","minItems":1,"maxItems":3,"items":{"type":"string"}}                                                                                | {"type":"array","minItems":1,"maxItems":3,"items":{"type":"string"}}                                                 |
      | {"type":"union","default":"x","options":[{"pattern":"^x","type":"string"},{"maximum":9,"type":"number"}]}                                                | {"anyOf":[{"type":"string","pattern":"^x"},{"type":"number","maximum":9}],"default":"x"}                                                            | {"anyOf":[{"type":"string","pattern":"^x"},{"type":"number","maximum":9}],"default":"x"}                             |
      | {"pickFrom":["audio"],"description":"D","definition":"audioUrl","title":"T","type":"ref"}                                                                | {"title":"T","description":"D","$ref":"#/$defs/audioUrl","x-cms-source":"audio"}                                                                    | {"title":"T","description":"D","$ref":"#/$defs/audioUrl"}                                                            |
      | {"type":"raw","schema":{"type":"string","format":"email","x-any":{"b":1,"a":2}}}                                                                         | {"type":"string","format":"email","x-any":{"b":1,"a":2}}                                                                                            | {"type":"string","format":"email","x-any":{"b":1,"a":2}}                                                             |
      | {"title":"Stone text","to":["grapheme"],"type":"reference"}                                                                                             | {"title":"Stone text","type":"object","x-cms-ref":["grapheme"],"required":["type","id"],"additionalProperties":false,"properties":{"type":{"enum":["grapheme"]},"id":{"type":"string","pattern":"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"}}} | {"title":"Stone text","$ref":"#/$defs/cms-grapheme"}                                                                 |
      | {"description":"D","to":["sound","word"],"type":"reference"}                                                                                            | {"description":"D","type":"object","x-cms-ref":["word","sound"],"required":["type","id"],"additionalProperties":false,"properties":{"type":{"enum":["word","sound"]},"id":{"type":"string","pattern":"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"}}} | {"description":"D","anyOf":[{"$ref":"#/$defs/cms-word"},{"$ref":"#/$defs/cms-sound"}]}                               |

  Scenario Outline: x-cms-ref lists a reference's kinds in canonical order, equal to its type enum
    Given a definition whose root has the field "r" with the node {"type":"reference","to":<to>}
    When I compile the definition
    Then the authoring property "r" should have "x-cms-ref" and "properties.type.enum" equal to <kinds>
    And the public $defs should be "<defs>"

    Examples:
      | to                           | kinds                        | defs                                                      |
      | ["grapheme"]                 | ["grapheme"]                 | cms-grapheme, cms-grapheme-sound                          |
      | ["word"]                     | ["word"]                     | cms-word, cms-grapheme-sound                              |
      | ["sound"]                    | ["sound"]                    | cms-sound                                                 |
      | ["word","grapheme"]          | ["grapheme","word"]          | cms-grapheme, cms-word, cms-grapheme-sound                |
      | ["sound","grapheme"]         | ["grapheme","sound"]         | cms-grapheme, cms-sound, cms-grapheme-sound               |
      | ["sound","word"]             | ["word","sound"]             | cms-word, cms-sound, cms-grapheme-sound                   |
      | ["sound","word","grapheme"]  | ["grapheme","word","sound"]  | cms-grapheme, cms-word, cms-sound, cms-grapheme-sound     |
      | ["syllable"]                 | ["syllable"]                 | cms-syllable                                              |
      | ["sentence","syllable"]      | ["syllable","sentence"]      | cms-syllable, cms-sentence                                |
      | ["sentence","word"]          | ["word","sentence"]          | cms-word, cms-grapheme-sound, cms-sentence                |

  # ── The document (contract §5.1, §5.2) ────────────────────────────────────────────────────────────────────────

  Scenario: The document is $schema, title, description, x-schema-version, the root's keywords, then $defs
    Given the definition:
      """
      { "format": "cms-definition/1", "schemaVersion": "3.0.0",
        "root": { "type": "object", "title": "Doc", "description": "The document", "fields": [
          { "key": "stone", "required": true, "node": { "type": "ref", "definition": "stone" } },
          { "key": "prompt", "node": { "type": "reference", "to": ["sound"] } } ] },
        "definitions": { "stone": { "type": "object", "fields": [{ "key": "StoneText", "required": true, "node": { "type": "reference", "title": "Stone text", "to": ["grapheme"] } }] } } }
      """
    When I compile the definition
    Then the authoring schema should have the keys "$schema, title, description, x-schema-version, type, required, additionalProperties, properties, $defs"
    And the authoring schema's "$schema" should be "https://json-schema.org/draft/2020-12/schema"
    And the authoring schema's "x-schema-version" should be "3.0.0"
    And the authoring $defs should be "stone"
    And the public $defs should be "stone, cms-grapheme, cms-sound, cms-grapheme-sound"
    And the public schema should hold no "x-cms-" keyword

  Scenario: A map root compiles to the root's map keywords; no definitions and no references means no $defs
    Given the definition:
      """
      { "format": "cms-definition/1", "schemaVersion": "1.0.0", "root": { "type": "map", "values": { "type": "integer" } } }
      """
    When I compile the definition
    Then the authoring schema should have the keys "$schema, x-schema-version, type, additionalProperties"
    And the public schema should have the keys "$schema, x-schema-version, type, additionalProperties"

  Scenario: Without app definitions, the public $defs hold only the reserved definitions the references use
    Given a definition whose root has the field "w" with the node {"type":"reference","to":["word"]}
    When I compile the definition
    Then the authoring schema should have the keys "$schema, x-schema-version, type, additionalProperties, properties"
    And the public $defs should be "cms-word, cms-grapheme-sound"

  # cms-public-defs.json: the first four definitions match ftm-cms's CMS_DEFS; the last two are this API's (Git Issue #114).
  Scenario: The reserved definitions are the contract's §5.3 JSON and Git Issue #114's two, byte for byte
    Then the reserved public definitions, serialized, should equal the fixture "cms-public-defs.json" byte for byte
    Given a definition whose root has the field "all" with the node {"type":"reference","to":["grapheme","word","sound","syllable","sentence"]}
    When I compile the definition
    Then the public $defs should be "cms-grapheme, cms-word, cms-sound, cms-grapheme-sound, cms-syllable, cms-sentence"
    And each reserved definition in the public schema should equal its entry in the fixture "cms-public-defs.json" byte for byte

  Scenario: Both schemas compile with Ajv 2020 strict, and the authoring schema accepts a reference, the public one its object
    Given a definition whose root has the field "pick" with the node {"type":"reference","to":["grapheme","sound"]}
    When I compile the definition
    Then the authoring schema should accept {"pick":{"type":"sound","id":"30000000-0000-4000-8000-000000000003"}}
    And the authoring schema should refuse {"pick":"a"}
    And the authoring schema should refuse {"pick":{"type":"word","id":"30000000-0000-4000-8000-000000000003"}}
    And the authoring schema should refuse {"pick":{"type":"sound","id":"not-a-uuid"}}
    And the public schema should accept {"pick":{"type":"sound","id":"30000000-0000-4000-8000-000000000003","phoneme":{"label":"/k/","ipa":null},"audioUrl":null,"grapheme":{"id":"10000000-0000-4000-8000-000000000003","text":"c"}}}
    And the public schema should refuse {"pick":{"type":"sound","id":"30000000-0000-4000-8000-000000000003"}}

  Scenario: A syllable or sentence reference compiles with Ajv 2020 strict; the public one accepts its resolved object (Git Issue #114)
    Given a definition whose root has the field "pick" with the node {"type":"reference","to":["syllable","sentence"]}
    When I compile the definition
    Then the authoring schema should accept {"pick":{"type":"sentence","id":"50000000-0000-4000-8000-000000000001"}}
    And the authoring schema should refuse {"pick":{"type":"word","id":"50000000-0000-4000-8000-000000000001"}}
    And the public schema should accept {"pick":{"type":"syllable","id":"50000000-0000-4000-8000-000000000001","text":"ka","audioUrl":null}}
    And the public schema should accept {"pick":{"type":"sentence","id":"50000000-0000-4000-8000-000000000002","text":"The cat sat.","audioUrl":"https://cms.example.org/api/public/sentences/50000000-0000-4000-8000-000000000002/audio","more":1}}
    And the public schema should refuse {"pick":{"type":"sentence","id":"50000000-0000-4000-8000-000000000002","audioUrl":null}}
    And the public schema should refuse {"pick":{"type":"syllable","id":"50000000-0000-4000-8000-000000000001","text":"","audioUrl":null}}

  # ── checkDefinition (contract §7.1) ───────────────────────────────────────────────────────────────────────────

  Scenario Outline: DEFAULT_INVALID for a default its own field refuses
    Given a definition whose root has the field "f" with the node <node>
    When I check the definition
    Then the check should not be ok
    And the check errors should be "DEFAULT_INVALID" at "/root/fields/0/node"

    Examples:
      | node                                                                              |
      | {"type":"string","minLength":3,"default":"ab"}                                    |
      | {"type":"enum","values":["a","b"],"default":"c"}                                  |
      | {"type":"union","options":[{"type":"integer"},{"type":"boolean"}],"default":"x"}  |
      | {"type":"integer","maximum":2,"default":3}                                        |

  Scenario Outline: RAW_INVALID for a fragment that does not compile or holds x-cms-ref
    Given a definition whose root has the field "f" with the node <node>
    When I check the definition
    Then the check should not be ok
    And the check errors should be "RAW_INVALID" at "/root/fields/0/node"

    Examples:
      | node                                                                                         |
      | {"type":"raw","schema":{"type":"strin"}}                                                     |
      | {"type":"raw","schema":{"anyOf":[{"type":"object","x-cms-ref":["grapheme"]}]}}               |

  Scenario: A raw fragment's $ref to a named definition resolves
    Given a definition whose root has the field "f" with the node {"type":"raw","schema":{"anyOf":[{"$ref":"#/$defs/name"},{"type":"null"}]}}
    And the named definitions:
      """
      { "name": { "type": "string" } }
      """
    When I check the definition
    Then the check should be ok with no errors

  Scenario: A check returns its errors and warnings, and schemas only when ok
    Given a definition whose root has the field "f" with the node {"type":"string","pattern":"(a+)+"}
    And the named definitions:
      """
      { "unused": { "type": "string" } }
      """
    When I check the definition
    Then the check should not be ok
    And the check errors should be "PATTERN_UNSAFE" at "/root/fields/0/node"
    And the check warnings should be "DEFINITION_UNUSED"
    And the check should have no schemas
    Given a definition whose root has the field "f" with the node {"type":"string","pattern":"^a+$"}
    When I check the definition
    Then the check should be ok with no errors
    And the check should have both schemas

  Scenario: Depth errors refuse the definition but other errors are still reported with them
    Given a definition nesting objects 9 deep with a field defaulting badly at the bottom
    When I check the definition
    Then the check should not be ok
    And the check error codes should be "DEPTH_EXCEEDED, DEFAULT_INVALID"

  Scenario: Patterns inside raw fragments are checked, patternProperties keys included
    Given a definition whose root has the field "f" with the node {"type":"raw","schema":{"patternProperties":{"(x|y)+":{"type":"string","pattern":"^ok$"}},"properties":{"g":{"pattern":"(\\d+)+"}}}}
    When I check the definition
    Then the check error codes should be "PATTERN_UNSAFE, PATTERN_UNSAFE"
    And the check errors should be at "/root/fields/0/node/schema/patternProperties, /root/fields/0/node/schema/properties/g"
