Feature: Importing JSON Schema 2020-12 into a definition (spec 017, contract §4)
  Import converts what the definition format models; anything else that affects validation keeps its smallest
  enclosing node as an as-is `raw` fragment (warning `IMPORTED_AS_RAW` naming the keywords); pure annotations are
  dropped (warning `IMPORT_DROPPED_ANNOTATION`). Unless a scenario says otherwise, the imported schema is
  `{ "$schema": <2020-12>, "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false,
  "properties": { "f": <subschema> } }`.

  # ── The mapping (one scenario per row of contract §4) ─────────────────────────────────────────────────────────

  Scenario Outline: Each modelled construct maps to its node
    When I import a schema whose property "f" is <subschema>
    Then the import should succeed with no warnings
    And the imported field "f" should be exactly <node>

    Examples:
      | subschema                                                                                                                                                                                                                                                                                     | node                                                                                                                                                        |
      | {"title":"T","description":"D","type":"string","minLength":1,"maxLength":5,"pattern":"^a","default":"ab"}                                                                                                                                                                                     | {"type":"string","title":"T","description":"D","minLength":1,"maxLength":5,"pattern":"^a","default":"ab"}                                                   |
      | {"type":"string","x-cms-source":"grapheme"}                                                                                                                                                                                                                                                   | {"type":"string","pickFrom":["grapheme"]}                                                                                                                   |
      | {"type":"string","x-cms-source":["grapheme","word"]}                                                                                                                                                                                                                                          | {"type":"string","pickFrom":["grapheme","word"]}                                                                                                            |
      | {"type":"integer","minimum":0,"maximum":9,"default":3}                                                                                                                                                                                                                                        | {"type":"integer","minimum":0,"maximum":9,"default":3}                                                                                                      |
      | {"type":"number","minimum":-0.5,"default":1.5}                                                                                                                                                                                                                                                | {"type":"number","minimum":-0.5,"default":1.5}                                                                                                              |
      | {"type":"boolean","default":true}                                                                                                                                                                                                                                                             | {"type":"boolean","default":true}                                                                                                                           |
      | {"enum":["Visible","Hidden"],"default":"Visible"}                                                                                                                                                                                                                                             | {"type":"enum","values":["Visible","Hidden"],"default":"Visible"}                                                                                           |
      | {"type":"string","enum":["a","b"]}                                                                                                                                                                                                                                                            | {"type":"enum","values":["a","b"]}                                                                                                                          |
      | {"const":"only"}                                                                                                                                                                                                                                                                              | {"type":"enum","values":["only"]}                                                                                                                           |
      | {"type":"object","required":["b"],"additionalProperties":false,"properties":{"a":{"type":"string"},"b":{"type":"integer"}}}                                                                                                                                                                   | {"type":"object","fields":[{"key":"a","required":false,"node":{"type":"string"}},{"key":"b","required":true,"node":{"type":"integer"}}]}                    |
      | {"type":"object","properties":{"Select your player":{"$ref":"#/$defs/url"}},"additionalProperties":{"$ref":"#/$defs/url"}}                                                                                                                                                                    | {"type":"map","values":{"type":"ref","definition":"url"},"fields":[{"key":"Select your player","required":false,"node":{"type":"ref","definition":"url"}}]} |
      | {"type":"object","additionalProperties":{"type":"boolean"}}                                                                                                                                                                                                                                   | {"type":"map","values":{"type":"boolean"},"fields":[]}                                                                                                      |
      | {"type":"array","minItems":1,"maxItems":3,"items":{"type":"string"}}                                                                                                                                                                                                                          | {"type":"array","items":{"type":"string"},"minItems":1,"maxItems":3}                                                                                        |
      | {"title":"Legacy","anyOf":[{"type":"string","minLength":1},{"type":"number","maximum":9}],"default":"x"}                                                                                                                                                                                      | {"type":"union","title":"Legacy","options":[{"type":"string","minLength":1},{"type":"number","maximum":9}],"default":"x"}                                   |
      | {"title":"T","description":"D","$ref":"#/$defs/url","x-cms-source":"audio"}                                                                                                                                                                                                                   | {"type":"ref","title":"T","description":"D","definition":"url","pickFrom":["audio"]}                                                                        |
      | {"title":"Stone","type":"object","x-cms-ref":["grapheme","sound"],"required":["type","id"],"additionalProperties":false,"properties":{"type":{"enum":["grapheme","sound"]},"id":{"type":"string","pattern":"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"}}} | {"type":"reference","title":"Stone","to":["grapheme","sound"]}                                                                                              |

  Scenario: The top level: x-schema-version, $schema, $defs; a missing version is "" until fixed
    When I import the schema:
      """
      { "$schema": "https://json-schema.org/draft/2020-12/schema", "title": "Doc", "x-schema-version": "2.1.0", "type": "object", "additionalProperties": false,
        "properties": { "a": { "$ref": "#/$defs/b" } }, "$defs": { "b": { "type": "string" } } }
      """
    Then the import should succeed with no warnings
    And the imported definition should be exactly:
      """
      { "format": "cms-definition/1", "schemaVersion": "2.1.0", "root": { "type": "object", "title": "Doc", "fields": [{ "key": "a", "required": false, "node": { "type": "ref", "definition": "b" } }] }, "definitions": { "b": { "type": "string" } } }
      """
    When I import the schema:
      """
      { "type": "object", "additionalProperties": false, "properties": {} }
      """
    Then the import should succeed with no warnings
    And the imported schema version should be ""
    And checking the imported definition should report "SCHEMA_VERSION_INVALID"

  Scenario: A $defs name the format does not allow is kept, and the check refuses it
    When I import the schema:
      """
      { "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false, "properties": { "a": { "$ref": "#/$defs/bad-name" } }, "$defs": { "bad-name": { "type": "string" } } }
      """
    Then the import should succeed with no warnings
    And checking the imported definition should report "DEFINITION_NAME_INVALID"

  Scenario Outline: Unmodelled constructs keep their smallest enclosing node as-is
    When I import a schema whose property "f" is <subschema>
    Then the import should succeed
    And the imported field "f" should be the raw fragment <subschema>
    And the import warnings should be "IMPORTED_AS_RAW" at "/f" mentioning "<keywords>"

    Examples:
      | subschema                                                                                                                                                                             | keywords             |
      | {"oneOf":[{"type":"string"},{"type":"integer"}]}                                                                                                                                      | type                 |
      | {"type":"string","allOf":[{"minLength":1}]}                                                                                                                                           | allOf                |
      | {"type":"string","not":{"const":"x"}}                                                                                                                                                 | not                  |
      | {"type":"object","properties":{"a":{"type":"integer"}},"additionalProperties":false,"if":{"properties":{"a":{"const":1}}},"then":{"properties":{"a":{"type":"integer","minimum":1}}}} | if                   |
      | {"type":"object","patternProperties":{"^x":{"type":"string"}}}                                                                                                                        | patternProperties    |
      | {"type":"object","additionalProperties":false,"properties":{},"propertyNames":{"maxLength":3}}                                                                                        | propertyNames        |
      | {"type":"object","additionalProperties":false,"properties":{},"minProperties":1}                                                                                                      | minProperties        |
      | {"type":"object","additionalProperties":false,"properties":{},"maxProperties":1}                                                                                                      | maxProperties        |
      | {"type":"object","additionalProperties":false,"properties":{"a":{"type":"string"},"b":{"type":"string"}},"dependentRequired":{"a":["b"]}}                                             | dependentRequired    |
      | {"type":"array","items":{"type":"string"},"uniqueItems":true}                                                                                                                         | uniqueItems          |
      | {"type":"array","items":{"type":"string"},"contains":{"const":"x"}}                                                                                                                   | contains             |
      | {"type":"array","prefixItems":[{"type":"string"}],"minItems":1,"items":false}                                                                                                         | prefixItems          |
      | {"type":"integer","exclusiveMinimum":0}                                                                                                                                               | exclusiveMinimum     |
      | {"type":"number","exclusiveMaximum":1}                                                                                                                                                | exclusiveMaximum     |
      | {"type":"integer","multipleOf":5}                                                                                                                                                     | multipleOf           |
      | {"type":["string","null"]}                                                                                                                                                            | ["string","null"]    |
      | {"type":"null"}                                                                                                                                                                       | "null"               |
      | {"type":"object","properties":{"a":{"type":"string"}}}                                                                                                                                | open object          |
      | {"type":"object","additionalProperties":true}                                                                                                                                         | additionalProperties |
      | {"$ref":"#/$defs/url","type":"string"}                                                                                                                                                | siblings "type"      |
      | {"type":"object","default":{},"additionalProperties":false,"properties":{}}                                                                                                           | default              |
      | {"type":"array","items":{"type":"string"},"default":[]}                                                                                                                               | default              |
      | {"enum":["a",null]}                                                                                                                                                                   | null                 |
      | {"anyOf":[{"type":"string"},{"type":"object"}]}                                                                                                                                       | primitives           |

  Scenario: A non-local $ref is kept as-is
    When I import the schema:
      """
      { "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false, "properties": { "f": { "$ref": "#/properties/g" }, "g": { "type": "string" } } }
      """
    Then the import should succeed
    And the import warnings should be "IMPORTED_AS_RAW" at "/f" mentioning "#/$defs/<name>"

  Scenario: Only the smallest enclosing node becomes raw: its siblings and its parent stay modelled
    When I import a schema whose property "f" is {"type":"object","additionalProperties":false,"required":["a"],"properties":{"a":{"type":"string","minLength":1},"b":{"type":"integer","multipleOf":2}}}
    Then the import should succeed
    And the imported field "f" should be exactly {"type":"object","fields":[{"key":"a","required":true,"node":{"type":"string","minLength":1}},{"key":"b","required":false,"node":{"type":"raw","schema":{"type":"integer","multipleOf":2}}}]}

  Scenario: Pure annotations are dropped, each node with a warning naming them
    When I import the schema:
      """
      { "$id": "https://ftm.example.org/schema.json", "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false,
        "properties": { "a": { "type": "string", "examples": ["x"], "$comment": "c", "deprecated": true, "readOnly": true, "writeOnly": false },
                        "b": { "type": "string", "x-cms-source": ["grapheme", "picture"] },
                        "c": { "type": "integer", "x-cms-source": "audio" } } }
      """
    Then the import should succeed
    And the import warnings should be:
      | code                      | path | mentioning   |
      | IMPORT_DROPPED_ANNOTATION |      | $id          |
      | IMPORT_DROPPED_ANNOTATION | /a   | examples     |
      | IMPORT_DROPPED_ANNOTATION | /b   | picture      |
      | IMPORT_DROPPED_ANNOTATION | /c   | x-cms-source |
    And the imported field "a" should be exactly {"type":"string"}
    And the imported field "b" should be exactly {"type":"string","pickFrom":["grapheme"]}

  Scenario Outline: Imports that are refused (IMPORT_FAILED) name the reason
    When I import the schema:
      """
      <schema>
      """
    Then the import should be refused mentioning "<reason>"

    Examples:
      | schema                                                                                       | reason           |
      | [1, 2]                                                                                       | JSON object      |
      | { "$schema": "http://json-schema.org/draft-07/schema#", "type": "object" }                   | 2020-12          |
      | { "type": "object", "properties": { "a": { "type": "nope" } } }                              | does not compile |
      | { "type": "string", "format": "email" }                                                      | does not compile |
      | { "type": "string" }                                                                         | root             |
      | { "type": "object", "properties": {} }                                                       | root             |
      | { "x-schema-version": 2, "type": "object", "additionalProperties": false, "properties": {} } | does not compile |

  # ── Feed The Monster 2.1.0 (SC-001, D5) ─────────────────────────────────────────────────────────────────────────

  Scenario: The FTM 2.1.0 schema imports to the committed definition, with no raw node and exactly the warnings of contract §3.2
    When I import the FTM schema fixture
    Then the import should succeed with no warnings
    And the imported definition should equal the fixture "ftm-definition.json"
    And the imported definition should have no raw node
    And checking the imported definition should give no error and exactly the warnings:
      | code                | path                                  | at                                | depth |
      | NESTING_DEEP        | /Levels/[]/LevelMeta                  | /definitions/levelMeta            | 4     |
      | NESTING_DEEP        | /Levels/[]/Puzzles                    | /definitions/level/fields/1/node  | 4     |
      | NESTED_OBJECT_LISTS | /Levels/[]/Puzzles                    | /definitions/level/fields/1/node  | 4     |
      | NESTING_DEEP        | /Levels/[]/Puzzles/[]                 | /definitions/puzzle               | 5     |
      | NESTING_DEEP        | /Levels/[]/Puzzles/[]/prompt          | /definitions/prompt               | 6     |
      | NESTING_DEEP        | /Levels/[]/Puzzles/[]/targetstones    | /definitions/puzzle/fields/2/node | 6     |
      | NESTED_OBJECT_LISTS | /Levels/[]/Puzzles/[]/targetstones    | /definitions/puzzle/fields/2/node | 6     |
      | NESTING_DEEP        | /Levels/[]/Puzzles/[]/targetstones/[] | /definitions/stone                | 7     |
      | NESTING_DEEP        | /Levels/[]/Puzzles/[]/foilstones      | /definitions/puzzle/fields/3/node | 6     |
      | NESTED_OBJECT_LISTS | /Levels/[]/Puzzles/[]/foilstones      | /definitions/puzzle/fields/3/node | 6     |
      | NESTING_DEEP        | /Levels/[]/Puzzles/[]/foilstones/[]   | /definitions/stone                | 7     |
    And importing the compiled definition again should give the same definition

  Scenario: The FTM corpus: the original and compile(import(original)) give the same verdict for every document
    When I import the FTM schema fixture
    Then the original and the compiled schema should agree on the seeded starter, the full English and the full Arabic documents
    And the original and the compiled schema should agree on these mutations of the starter:
      | op     | pointer                                      | value                                                                                                     | original |
      | remove | /title                                       |                                                                                                           | invalid  |
      | set    | /title                                       | 5                                                                                                         | invalid  |
      | set    | /title                                       | ""                                                                                                        | invalid  |
      | remove | /RightToLeft                                 |                                                                                                           | invalid  |
      | set    | /RightToLeft                                 | "yes"                                                                                                     | invalid  |
      | remove | /FeedbackTexts                               |                                                                                                           | invalid  |
      | set    | /FeedbackTexts                               | []                                                                                                        | invalid  |
      | set    | /FeedbackTexts                               | ["a","b","c","d"]                                                                                         | invalid  |
      | set    | /FeedbackTexts/0                             | ""                                                                                                        | invalid  |
      | set    | /FeedbackAudios/0                            | "not a url"                                                                                               | invalid  |
      | set    | /FeedbackAudios                              | ["https://a.example/1.mp3","https://a.example/2.mp3","https://a.example/3.mp3","https://a.example/4.mp3"] | invalid  |
      | remove | /OtherAudios                                 |                                                                                                           | invalid  |
      | set    | /OtherAudios/Extra key                       | "not a url"                                                                                               | invalid  |
      | set    | /OtherAudios/Extra key                       | "https://a.example/x.mp3"                                                                                 | valid    |
      | set    | /OtherAudios/Select your player              | 5                                                                                                         | invalid  |
      | remove | /majversion                                  |                                                                                                           | invalid  |
      | set    | /majversion                                  | -1                                                                                                        | invalid  |
      | set    | /majversion                                  | 1.5                                                                                                       | invalid  |
      | set    | /minversion                                  | "1"                                                                                                       | invalid  |
      | set    | /langname                                    | ""                                                                                                        | invalid  |
      | set    | /version                                     | true                                                                                                      | invalid  |
      | set    | /version                                     | "1.2"                                                                                                     | valid    |
      | set    | /version                                     | 3                                                                                                         | valid    |
      | set    | /aboutCompany                                | 5                                                                                                         | invalid  |
      | set    | /colour                                      | "red"                                                                                                     | invalid  |
      | set    | /Levels                                      | []                                                                                                        | invalid  |
      | remove | /Levels/0/LevelMeta                          |                                                                                                           | invalid  |
      | set    | /Levels/0/extra                              | 1                                                                                                         | invalid  |
      | set    | /Levels/0/Puzzles                            | []                                                                                                        | invalid  |
      | set    | /Levels/0/LevelMeta/LevelNumber              | -1                                                                                                        | invalid  |
      | set    | /Levels/0/LevelMeta/PromptType               | "Shown"                                                                                                   | invalid  |
      | set    | /Levels/0/LevelMeta/LevelType                | "Sentence"                                                                                                | invalid  |
      | set    | /Levels/0/LevelMeta/csvType                  | "other"                                                                                                   | invalid  |
      | set    | /Levels/0/LevelMeta/PromptFadeout            | "4a"                                                                                                      | invalid  |
      | set    | /Levels/0/LevelMeta/PromptFadeout            | "-4"                                                                                                      | valid    |
      | set    | /Levels/0/LevelMeta/PromptFadeout            | 1.5                                                                                                       | invalid  |
      | set    | /Levels/0/LevelMeta/LetterGroup              | -1                                                                                                        | invalid  |
      | set    | /Levels/0/LevelMeta/extra                    | true                                                                                                      | invalid  |
      | remove | /Levels/0/LevelMeta/LevelType                |                                                                                                           | invalid  |
      | remove | /Levels/0/Puzzles/0/prompt                   |                                                                                                           | invalid  |
      | set    | /Levels/0/Puzzles/0/SegmentNumber            | -1                                                                                                        | invalid  |
      | set    | /Levels/0/Puzzles/0/extra                    | 1                                                                                                         | invalid  |
      | set    | /Levels/0/Puzzles/0/targetstones             | []                                                                                                        | invalid  |
      | set    | /Levels/0/Puzzles/0/foilstones               | []                                                                                                        | invalid  |
      | set    | /Levels/0/Puzzles/0/prompt/PromptText        | ""                                                                                                        | invalid  |
      | set    | /Levels/0/Puzzles/0/prompt/PromptAudio       | "ftp://x.example/a.mp3"                                                                                   | invalid  |
      | set    | /Levels/0/Puzzles/0/prompt/PromptAudio       | " https://x.example/a.mp3"                                                                                | valid    |
      | set    | /Levels/0/Puzzles/0/prompt/extra             | 1                                                                                                         | invalid  |
      | set    | /Levels/0/Puzzles/0/targetstones/0/StoneText | ""                                                                                                        | invalid  |
      | set    | /Levels/0/Puzzles/0/targetstones/0/StoneText | 5                                                                                                         | invalid  |
      | set    | /Levels/0/Puzzles/0/foilstones/0/extra       | 1                                                                                                         | invalid  |
      | remove | /Levels/0/Puzzles/0/foilstones/0/StoneText   |                                                                                                           | invalid  |
      | set    | /Levels/0/LevelMeta/PromptFadeout            | 0                                                                                                         | valid    |
