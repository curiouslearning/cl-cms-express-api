Feature: The MCP tool registry registers, describes and filters tools

  Scenario Outline: A malformed tool is refused at registration with a message naming it
    When I register a tool named "<name>" that requires "<requires>" with <annotations>
    Then registration should fail mentioning "<mention>"

    Examples:
      | name           | requires | annotations                                     | mention                     |
      | Foo            | read     | readOnlyHint                                    | ^[a-z][a-z0-9_]{0,63}$      |
      | a.b            | read     | readOnlyHint                                    | a.b                         |
      | library_create | edit     | readOnlyHint                                    | cannot set readOnlyHint     |
      | library_delete_asset | edit | no hints                                        | must set destructiveHint    |
      | library_get    | read     | no hints                                        | must set readOnlyHint       |

  Scenario: A name of 65 characters is refused
    When I register a tool with a 65 character name
    Then registration should fail mentioning "^[a-z][a-z0-9_]{0,63}$"

  Scenario: A duplicate name is refused and the first tool stays
    Given a registered tool "library_get" that requires "read"
    When I register a tool named "library_get" that requires "read" with readOnlyHint
    Then registration should fail mentioning "already registered"
    And the registry should hold 1 tool

  Scenario: A duplicate inside one module leaves the registry untouched
    When I register one module with two tools named "a_one"
    Then registration should fail mentioning "already registered"
    And the registry should hold 0 tools

  Scenario: A schema that JSON Schema cannot describe is refused
    When I register a tool whose input schema holds a Date
    Then registration should fail mentioning "library_odd"
    And registration should fail mentioning "cannot be converted"

  Scenario: A schema that does not describe an object is refused
    When I register a tool whose input schema is a string
    Then registration should fail mentioning "must describe an object"

  Scenario: Input schemas are described as a caller sends them
    Given a registered tool "library_coerce" with a coerced number and a transformed text field
    When I list the tools as an "edit" token owned by an "admin"
    Then the tool "library_coerce" should describe the properties "limit" and "gloss"
    And the tool "library_coerce" should have an object input schema
    And the tool "library_coerce" should have an object output schema

  Scenario: A union of objects is described as an object
    Given a registered tool "library_union" taking a discriminated union
    When I list the tools as an "edit" token owned by an "admin"
    Then the tool "library_union" should have an object input schema

  Scenario Outline: A caller sees only the tools it may call
    Given a registered tool "a_read" that requires "read"
    And a registered tool "a_upload" that requires "upload"
    And a registered tool "a_edit" that requires "edit"
    And a registered tool "a_admin" that requires "admin"
    When I list the tools as <token> owned by <owner>
    Then the listed tools should be <tools>

    Examples:
      | token           | owner         | tools                      |
      | an "upload" token | an "admin"    | "a_read", "a_upload"       |
      | an "edit" token   | an "admin"    | "a_read", "a_upload", "a_edit", "a_admin" |
      | an "edit" token   | a "contributor" | "a_read", "a_upload"     |
      | an "edit" token   | a "user"      | "a_read", "a_upload", "a_edit" |

  Scenario: The listing carries each tool's description and annotations
    Given a registered tool "a_read" that requires "read"
    When I list the tools as an "upload" token owned by an "admin"
    Then the tool "a_read" should be described with title "A read" and readOnlyHint true

  Scenario: No file of the registry imports a feature
    Then no source file under "src/features/mcp" should import another feature
