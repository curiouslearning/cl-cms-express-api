Feature: The TypeScript types cannot drift from the JSON Schemas (spec 026, CLT-202 AC13)

  Each TypeScript type has a shape in the step file, keyed by exactly its own keys (the compiler refuses a missing or
  extra key) and valued with the JSON type computed from each property's TypeScript type. The schema must list the same
  properties, require all of them except the type's optional ones (and not require those), give each the same JSON
  type, use the same enums and point arrays at the right definition.

  Scenario Outline: A type matches its schema object
    Then the type "<type>" should match the "<file>" schema at "<at>"

    Examples:
      | type            | file          | at                |
      | V2Index         | index         |                   |
      | V2IndexLanguage | index         | /$defs/language   |
      | V2LanguageFile  | language file |                   |
      | V2App           | language file | /$defs/app        |
      | V2Icon          | language file | /$defs/icon       |
      | V2Pack          | language file | /$defs/pack       |
      | V2LanguageAsset | language file | /$defs/asset      |
      | PackManifest    | pack manifest |                   |
      | PackFile        | pack manifest | /$defs/file       |

  Scenario: An optional field must be optional in the schema, and a required one required
    Then comparing the language file shape with "assets" required to the schema should report "assets: not required in the schema"
    And comparing the language file shape with "apps" optional to the schema should report "apps: required in the schema, optional in the type"

  Scenario: A difference is reported
    Then comparing a shape with an extra "colour", a "book" typed "string" and an "orientation" enum without "auto" to the app schema should report:
      | difference                                                     |
      | colour: in the type, not in the schema                         |
      | book: type string in the type, string\|null in the schema      |
      | orientation: enum portrait,landscape in the type, portrait,landscape,auto in the schema |

  Scenario Outline: The schemas use the path helpers' patterns
    Then the "<file>" schema at "<at>" should have the pattern <pattern>

    Examples:
      | file          | at                              | pattern                |
      | pack manifest | /$defs/filePath                 | PACK_FILE_PATH_PATTERN |
      | pack manifest | /$defs/itemId                   | ITEM_ID_PATTERN        |
      | language file | /$defs/itemId                   | ITEM_ID_PATTERN        |
      | language file | /$defs/slug                     | SLUG_PATTERN           |
      | language file | /properties/langCode            | SLUG_PATTERN           |
      | index         | /$defs/language/properties/code | SLUG_PATTERN           |
      | language file | /$defs/app/properties/url       | APP_URL_PATTERN        |
