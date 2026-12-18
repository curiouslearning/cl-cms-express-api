Feature: Byte-for-byte agreement with ftm-cms's content schema 3.0.0 (spec 017, SC-009, contract §5)
  ftm-cms builds content-schema 3.0.0 against the contract: its authoring schema (`content-schema.json`) and the public
  schema it generates from it (`schemas/content-schema-3.0.0.public.json`, with the pinned `cms-*` definitions). The
  fixtures are verbatim copies from ftm-cms (see the step file for the commit). Importing the authoring schema and
  compiling it back must give both files byte for byte; a difference in the `cms-*` part is a contract change for both
  projects.
  `cms-public-defs.json` is the exception: its first four definitions match ftm-cms's `CMS_DEFS`; the last two
  (`cms-syllable`, `cms-sentence`, Git Issue #114) are this API's, which ftm-cms does not have.

  Scenario: ftm-cms's 3.0.0 authoring schema imports without errors or raw nodes
    When I import ftm-cms's 3.0.0 authoring schema
    Then the import should succeed without errors, warnings other than depth, or raw nodes
    And the imported definition should be at the schema version "3.0.0"

  Scenario: Compiling the import gives ftm-cms's public schema byte for byte, and its cms-* definitions equal the contract's
    When I import ftm-cms's 3.0.0 authoring schema
    Then the compiled public schema should equal the fixture "ftm-content-schema-3.0.0.public.json" byte for byte
    And the public schema's cms-* definitions should be "cms-grapheme, cms-word, cms-sound, cms-grapheme-sound", each equal to its entry in the fixture "cms-public-defs.json" byte for byte

  Scenario: Compiling the import back gives ftm-cms's authoring schema byte for byte (the import keeps the key order)
    When I import ftm-cms's 3.0.0 authoring schema
    Then the compiled authoring schema should equal the fixture "ftm-content-schema-3.0.0.json" byte for byte
