Feature: library_upsert_assets dry run (spec 021, T025)
  Up to 500 items of one type are compared with the language library by natural key (text; label for a phoneme). A dry
  run, the default, reports what would be created, changed (before and after), left unchanged and in conflict, with a
  stable planHash, and writes nothing.
  Seed: English graphemes a-z (10000000-...NN), phonemes with the same labels a-z, one sound each; no words, syllables or
  sentences.

  @tool:library_upsert_assets
  Scenario: A dry run is the default and reports new, changed and unchanged phonemes without writing
    Given an "edit" token owned by a "user"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"phoneme","items":[{"label":"sh"},{"label":"a","ipa":"æ"},{"label":"b"}]}
    Then the result is not an error
    And the result "dryRun" equals true
    And the result "applied" equals false
    And the result "created" has 1 items
    And the result "created.0.text" equals "sh"
    And the result "changed" has 1 items
    And the result "changed.0.key" equals "en.phoneme.a"
    And the result "changed.0.before" equals {"ipa":null}
    And the result "changed.0.after" equals {"ipa":"æ"}
    And the result "unchanged" equals 1
    And the result "conflicts" has 0 items
    And the result "planHash" is a string
    When I call the tool "library_get_asset" with {"key":"en.phoneme.sh"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_get_asset" with {"key":"en.phoneme.a"}
    Then the result "detail.ipa" equals null
    When I call the tool "library_get_summary" with {"language":"en"}
    Then the result "counts.phoneme.total" equals 26

  @tool:library_upsert_assets
  Scenario: The plan hash is stable for the same batch and library, and changes with either
    Given an "edit" token owned by a "user"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[{"text":"ba"},{"text":"be"}]}
    And I remember the result field "planHash" as "first"
    And I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[{"text":"ba"},{"text":"be"}]}
    Then the result "planHash" equals "{{first}}"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[{"text":"ba"},{"text":"bi"}]}
    Then the result "planHash" does not equal "{{first}}"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    And I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[{"text":"ba"},{"text":"be"}]}
    Then the result "planHash" does not equal "{{first}}"
    And the result "unchanged" equals 1

  @tool:library_upsert_assets
  Scenario: Graphemes are planned by text; sounds are added, never removed
    Given an "edit" token owned by a "user"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"grapheme","items":[{"text":"sh","notes":"digraph","sounds":["a"]},{"text":"a","notes":"vowel","sounds":["c"]},{"text":"b","sounds":["b"]}]}
    Then the result "created" has 1 items
    And the result "changed" has 1 items
    And the result "changed.0.key" equals "en.grapheme.a"
    And the result "changed.0.before.notes" equals ""
    And the result "changed.0.after.notes" equals "vowel"
    And the result "changed.0.after.sounds" has 2 items
    And the result "unchanged" equals 1
    And the result "conflicts" has 0 items

  @tool:library_upsert_assets
  Scenario: Words are planned by text with their segments resolved
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    When I call the tool "library_upsert_assets" with {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"]},{"text":"bat","segments":["b","a","t"],"gloss":"a club","tags":["noun"]},{"text":"act","segments":["a","c","t"]}]}
    Then the result "created" has 2 items
    And the result "changed" has 0 items
    And the result "unchanged" equals 1
    When I call the tool "library_upsert_assets" with {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a pet"},{"text":"bat","segments":["b","a","t"]}]}
    Then the result "changed" has 1 items
    And the result "changed.0.key" equals "en.word.cat"
    And the result "changed.0.after" equals {"gloss":"a pet"}
    And the result "created" has 1 items

  @tool:library_upsert_assets
  Scenario: Syllables and sentences are planned by text
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"sentence","language":"en","text":"a b","gloss":"letters"}
    When I call the tool "library_upsert_assets" with {"language":"en","type":"sentence","items":[{"text":"a b","gloss":"two letters"},{"text":"c d"}]}
    Then the result "changed" has 1 items
    And the result "changed.0.before" equals {"gloss":"letters"}
    And the result "created" has 1 items
    When I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[{"text":"ba"}]}
    Then the result "created" has 1 items

  @tool:library_upsert_assets
  Scenario: Duplicates, unresolved references and invalid items are conflicts; the rest is still planned
    Given an "edit" token owned by a "user"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"]},{"text":"dup","segments":["a"]},{"text":"dup","segments":["b"]},{"text":"zed","segments":["c","zz"]},{"text":"bad"},{"text":"ok","segments":["a"],"extra":1}]}
    Then the result "created" has 1 items
    And the result "conflicts" has 5 items
    And the result "conflicts.0.index" equals 1
    And the result "conflicts.0.reason" contains "Duplicate in the batch"
    And the result "conflicts.1.index" equals 2
    And the result "conflicts.2.index" equals 3
    And the result "conflicts.2.reason" contains "segments.1"
    And the result "conflicts.3.index" equals 4
    And the result "conflicts.4.index" equals 5
    And the result "conflicts.3.item" equals {"text":"bad"}

  @tool:library_upsert_assets
  Scenario: A grapheme naming a phoneme that does not exist, and a segment from another language, are conflicts
    Given an "edit" token owned by a "user"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"grapheme","items":[{"text":"sh","sounds":["nope"]}]}
    Then the result "conflicts" has 1 items
    And the result "created" has 0 items
    When I call the tool "library_upsert_assets" with {"language":"en","type":"word","items":[{"text":"cat","segments":["30000000-0000-4000-8000-0000000000ff"]}]}
    Then the result "conflicts" has 1 items

  @tool:library_upsert_assets
  Scenario: Zero items, 501 items, an unknown type and an unknown language are VALIDATION
    Given an "edit" token owned by a "user"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[]}
    Then the result is an error "VALIDATION"
    When I call the upsert tool with 501 generated "syllable" items in "en"
    Then the result is an error "VALIDATION"
    And the error message should include "500"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"banana","items":[{"text":"x"}]}
    Then the result is an error "VALIDATION"
    When I call the tool "library_upsert_assets" with {"language":"zz","type":"syllable","items":[{"text":"x"}]}
    Then the result is an error "VALIDATION"

  @tool:library_upsert_assets
  Scenario: The description gives the import order, and an upload token cannot see the tool
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tool "library_upsert_assets" description should include "phonemes, then graphemes"
    And the listed tool "library_upsert_assets" should not be annotated read-only
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "library_upsert_assets"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[{"text":"x"}]}
    Then the result is an error "FORBIDDEN"
