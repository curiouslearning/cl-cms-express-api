Feature: App schemas and content validation
  App schemas are JSON Schema draft 2020-12 documents with a string "x-schema-version", compiled by Ajv 8 (Ajv2020,
  strict, all errors). Content documents are validated against them; problems are listed as JSON Pointer paths and
  messages, at most 50. Compiled validators are cached per app, schema version and schema text.

  Scenario: The seeded FTM schema is ftm-cms 702627c9 (2.1.0, no $id, x-cms-source), compiles, and the seeded content matches it
    Then the FTM schema fixture file should have the sha256 "f149c3089dd42b20730dec080b530a7a4266ce92b3e4230cd0a19379fa9946ce"
    And the FTM schema fixture should have no "$id"
    And the FTM schema fixture should annotate exactly:
      | property    | source             |
      | StoneText   | "grapheme"         |
      | PromptText  | ["grapheme","word"] |
      | PromptAudio | "audio"            |
    When I check the FTM schema fixture
    Then the schema should be accepted with the version "2.1.0"
    When I validate the English starter fixture against the FTM schema fixture
    Then the document should be valid

  Scenario: The x-cms-ref annotation (spec 017, contract §5.1) compiles in strict mode and never affects validation
    Given the annotated schema {"x-schema-version":"3.0.0","type":"object","properties":{"Stone":{"type":"string","x-cms-ref":["grapheme"]},"Any":{"x-cms-ref":"anything at all"}}}
    When I check the annotated schema
    Then the schema should be accepted with the version "3.0.0"
    When I validate the document {"Stone":"free text","Any":42} against the annotated schema
    Then the document should be valid

  Scenario: The x-cms-source annotation (contract v3 §5) compiles in strict mode and never affects validation
    Given the annotated schema {"x-schema-version":"2.1.0","type":"object","required":["StoneText","PromptText","PromptAudio"],"additionalProperties":false,"properties":{"StoneText":{"type":"string","x-cms-source":"grapheme"},"PromptText":{"type":"string","x-cms-source":["grapheme","word"]},"PromptAudio":{"$ref":"#/$defs/audio","x-cms-source":"audio"},"Other":{"type":"string","x-cms-source":"something-new"}},"$defs":{"audio":{"type":"string","minLength":1}}}
    When I check the annotated schema
    Then the schema should be accepted with the version "2.1.0"
    When I validate the document {"StoneText":"not a grapheme","PromptText":"anything","PromptAudio":"https://elsewhere.example.org/a.mp3","Other":"x"} against the annotated schema
    Then the document should be valid
    When I validate the document {"StoneText":"a","PromptText":"b","PromptAudio":""} against the annotated schema
    Then the document should be invalid with 1 problem
    And the problems should be:
      | path         | message                                  |
      | /PromptAudio | must NOT have fewer than 1 characters    |

  Scenario Outline: x-cms-source is accepted with any value
    When I check the schema {"x-schema-version":"1.0.0","type":"object","properties":{"a":{"type":"string","x-cms-source":<value>}}}
    Then the schema should be accepted with the version "1.0.0"

    Examples:
      | value              |
      | "word"             |
      | ["grapheme","word"] |
      | 3                  |
      | null               |

  Scenario Outline: A schema without a usable version, or that does not compile, is refused
    When I check the schema <schema>
    Then the schema should be refused with a message mentioning "<problem>"

    Examples:
      | schema                                                                                      | problem                        |
      | {"type":"object"}                                                                           | x-schema-version               |
      | {"type":"object","x-schema-version":2}                                                      | x-schema-version               |
      | {"type":"object","x-schema-version":""}                                                     | x-schema-version               |
      | {"type":"object","x-schema-version":"1.0.0","colour":"red"}                                 | colour                         |
      | {"x-schema-version":"1.0.0","$ref":"https://example.org/other.json"}                        | https://example.org/other.json |
      | {"x-schema-version":"1.0.0","type":"object","properties":{"a":{"type":"string","format":"email"}}} | format                  |
      | {"x-schema-version":"1.0.0","type":"nothing"}                                               | type                           |
      | []                                                                                          | JSON object                    |
      | "a schema"                                                                                  | JSON object                    |

  Scenario: Problems are listed with JSON Pointer paths, the root as "/"
    When I validate the document {"title":1,"extra":true} against the schema {"x-schema-version":"1.0.0","type":"object","required":["title","Levels"],"additionalProperties":false,"properties":{"title":{"type":"string"},"Levels":{"type":"array"}}}
    Then the document should be invalid with 3 problems
    And the problems should be:
      | path   | message                                  |
      | /      | must have required property 'Levels'     |
      | /      | must NOT have additional property "extra" |
      | /title | must be string                           |

  Scenario: Nested problems point at the offending value
    When I validate the English starter fixture with "Levels/0/LevelMeta" removed against the FTM schema fixture
    Then the document should be invalid with 1 problem
    And the problems should be:
      | path      | message                                 |
      | /Levels/0 | must have required property 'LevelMeta' |

  Scenario: At most 50 problems are listed, the total is kept
    When I validate a document with 60 wrong items against the schema {"x-schema-version":"1.0.0","type":"array","items":{"type":"string"}}
    Then the document should be invalid with 60 problems
    And 50 problems should be listed, the first at "/0" and the last at "/49"

  Scenario: Validators are compiled once per app, version and schema text
    Given a validator cache
    When I validate {"a":"x"} for app "A" with the schema {"x-schema-version":"1.0.0","type":"object","properties":{"a":{"type":"string"}}}
    And I validate {"a":"y"} for app "A" with the schema {"x-schema-version":"1.0.0","type":"object","properties":{"a":{"type":"string"}}}
    Then the cache should have compiled 1 schema
    When I validate {"a":"x"} for app "B" with the schema {"x-schema-version":"1.0.0","type":"object","properties":{"a":{"type":"string"}}}
    Then the cache should have compiled 2 schemas
    When I validate {"a":"x"} for app "A" with the schema {"x-schema-version":"1.0.0","type":"object","properties":{"a":{"type":"integer"}}}
    Then the cache should have compiled 3 schemas
    And the last document should be invalid

  Scenario: Two schemas sharing an $id do not collide
    Given a validator cache
    When I validate {"a":1} for app "A" with the schema {"$id":"https://example.org/s.json","x-schema-version":"1.0.0","type":"object"}
    And I validate {"a":1} for app "B" with the schema {"$id":"https://example.org/s.json","x-schema-version":"1.0.0","type":"array"}
    Then the last document should be invalid

  Scenario: Two versions of one app's schema sharing an $id both compile (a schema PATCH or reload)
    Given a validator cache
    When I validate {"a":1} for app "A" with the schema {"$id":"https://example.org/s.json","x-schema-version":"1.0.0","type":"object"}
    And I validate {"a":1} for app "A" with the schema {"$id":"https://example.org/s.json","x-schema-version":"2.0.0","type":"array"}
    Then the cache should have compiled 2 schemas
    And the last document should be invalid
    When I validate {"a":1} for app "A" with the schema {"$id":"https://example.org/s.json","x-schema-version":"2.0.0","type":"object"}
    Then the cache should have compiled 3 schemas
    And the last document should be valid

  Scenario: The cache keeps a bounded number of validators
    Given a validator cache of at most 2 validators
    When I validate {} for app "A" with the schema {"x-schema-version":"1.0.0","type":"object"}
    And I validate {} for app "B" with the schema {"x-schema-version":"1.0.0","type":"object"}
    And I validate {} for app "A" with the schema {"x-schema-version":"1.0.0","type":"object"}
    And I validate {} for app "C" with the schema {"x-schema-version":"1.0.0","type":"object"}
    Then the cache should have compiled 3 schemas
    When I validate {} for app "A" with the schema {"x-schema-version":"1.0.0","type":"object"}
    Then the cache should have compiled 3 schemas
    When I validate {} for app "B" with the schema {"x-schema-version":"1.0.0","type":"object"}
    Then the cache should have compiled 4 schemas

  Scenario: A stored schema that no longer compiles is an internal error
    Given a validator cache
    When I validate {} for app "A" with the stored schema {"x-schema-version":"1.0.0","type":"nothing"}
    Then validating should fail with "does not compile"
