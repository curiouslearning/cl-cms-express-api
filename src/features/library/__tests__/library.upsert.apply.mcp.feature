Feature: library_upsert_assets apply (spec 021, T026)
  With dryRun false the plan is applied by the UpsertAssetsWorkflow: one transaction, all or nothing, registry entries
  included. A plan with any conflict, or one that is not the plan the client reviewed, writes nothing.
  Seed: English graphemes a-z (10000000-...NN), phonemes with the same labels a-z, one sound each; "c" is 03.

  @tool:library_upsert_assets
  Scenario: Applying a word list creates the words with their keys and a repeat reports all unchanged
    Given an "edit" token owned by a "user"
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a pet","tags":["noun"]},{"text":"act","segments":["a","c","t"]}]}
    Then the result is not an error
    And the result "dryRun" equals false
    And the result "applied" equals true
    And the result "created" has 2 items
    And the result "created.0.key" equals "en.word.cat"
    And the result "created.1.key" equals "en.word.act"
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result "gloss" equals "a pet"
    And the result "tags" equals ["noun"]
    And the result "detail.segments" has 3 items
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a pet","tags":["noun"]},{"text":"act","segments":["a","c","t"]}]}
    Then the result "applied" equals true
    And the result "created" has 0 items
    And the result "changed" has 0 items
    And the result "unchanged" equals 2

  @tool:library_upsert_assets
  Scenario: Phonemes, graphemes with sounds, syllables and sentences are applied, and a change is applied as shown
    Given an "edit" token owned by a "user"
    When I apply the upsert {"language":"en","type":"phoneme","items":[{"label":"sh","ipa":"ʃ"},{"label":"a","ipa":"æ"}]}
    Then the result "created" has 1 items
    And the result "changed" has 1 items
    When I call the tool "library_get_asset" with {"key":"en.phoneme.a"}
    Then the result "detail.ipa" equals "æ"
    When I apply the upsert {"language":"en","type":"grapheme","items":[{"text":"sh","notes":"digraph","sounds":["sh"]},{"text":"s","sounds":["sh"]}]}
    Then the result "created" has 1 items
    And the result "changed" has 1 items
    When I call the tool "library_get_asset" with {"key":"en.grapheme.sh"}
    Then the result "detail.sounds" has 1 items
    And the result "detail.sounds.0.phoneme.label" equals "sh"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.s"}
    Then the result "detail.sounds" has 2 items
    And the result "detail.sounds.0.phoneme.label" equals "s"
    And the result "detail.sounds.1.phoneme.label" equals "sh"
    When I apply the upsert {"language":"en","type":"syllable","items":[{"text":"ba"},{"text":"be"}]}
    And I apply the upsert {"language":"en","type":"sentence","items":[{"text":"a b","gloss":"letters"}]}
    And I apply the upsert {"language":"en","type":"sentence","items":[{"text":"a b","gloss":"two letters"}]}
    Then the result "changed" has 1 items
    When I call the tool "library_get_asset" with {"key":"en.sentence.a-b"}
    Then the result "gloss" equals "two letters"

  @tool:library_upsert_assets
  Scenario: Sounds added to an existing grapheme come after its existing sounds
    Given an "edit" token owned by a "user"
    And I apply the upsert {"language":"en","type":"phoneme","items":[{"label":"th"},{"label":"dh"},{"label":"zh"}]}
    And I apply the upsert {"language":"en","type":"grapheme","items":[{"text":"th","sounds":["th","dh"]}]}
    And I apply the upsert {"language":"en","type":"word","items":[{"text":"this","segments":[{"grapheme":"th","phoneme":"dh"}]}]}
    When I apply the upsert {"language":"en","type":"grapheme","items":[{"text":"th","sounds":["zh"]}]}
    Then the result "changed" has 1 items
    When I call the tool "library_get_asset" with {"key":"en.grapheme.th"}
    Then the result "detail.sounds" has 3 items
    And the result "detail.sounds.0.phoneme.label" equals "th"
    And the result "detail.sounds.0.sortOrder" equals 0
    And the result "detail.sounds.1.phoneme.label" equals "dh"
    And the result "detail.sounds.1.sortOrder" equals 1
    And the result "detail.sounds.2.phoneme.label" equals "zh"
    And the result "detail.sounds.2.sortOrder" equals 2
    When I call the tool "library_get_asset" with {"key":"en.word.this"}
    Then the result "detail.segments.0.sound.phoneme.label" equals "dh"

  @tool:library_upsert_assets
  Scenario: Sortorders with a gap number the new sound after the highest one
    Given an "edit" token owned by a "user"
    And I apply the upsert {"language":"en","type":"phoneme","items":[{"label":"th"},{"label":"dh"},{"label":"zh"}]}
    And I apply the upsert {"language":"en","type":"grapheme","items":[{"text":"th","sounds":["th","dh"]}]}
    And I call the tool "library_get_asset" with {"key":"en.grapheme.th"}
    And I remember the result field "detail.sounds.1.id" as "second"
    And I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.th","soundId":"{{second}}","sortOrder":5}
    When I apply the upsert {"language":"en","type":"grapheme","items":[{"text":"th","sounds":["zh"]}]}
    And I call the tool "library_get_asset" with {"key":"en.grapheme.th"}
    Then the result "detail.sounds" has 3 items
    And the result "detail.sounds.2.phoneme.label" equals "zh"
    And the result "detail.sounds.2.sortOrder" equals 6

  @tool:library_upsert_assets
  Scenario: A word whose segments change has them replaced, and the registry fingerprint follows
    Given an "edit" token owned by a "user"
    And I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"]}]}
    And I call the tool "library_create_snapshot" with {"language":"en"}
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a"]}]}
    Then the result "changed" has 1 items
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result "detail.segments" has 2 items
    When I call the tool "library_create_snapshot" with {"language":"en"}
    Then the result "unchanged" equals false

  @tool:library_upsert_assets
  Scenario: A word changed to no segments has its segments removed, as REST allows
    Given an "edit" token owned by a "user"
    And I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"]}]}
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":[]}]}
    Then the result "changed" has 1 items
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result "detail.segments" has 0 items
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":[]}]}
    Then the result "unchanged" equals 1

  @tool:library_upsert_assets
  Scenario: Applying the same import twice finds nothing to change, whatever the tags
    Given an "edit" token owned by a "user"
    And I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"tags":[]},{"text":"act","segments":["a","c","t"]},{"text":"cab","segments":["c","a","b"],"tags":["x"]}]}
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"tags":[]},{"text":"act","segments":["a","c","t"]},{"text":"cab","segments":["c","a","b"],"tags":["x"]}]}
    Then the result "changed" has 0 items
    And the result "unchanged" equals 3
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cab","segments":["c","a","b"],"tags":[]}]}
    Then the result "changed" has 1 items
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cab","segments":["c","a","b"],"tags":[]}]}
    Then the result "unchanged" equals 1

  @tool:library_upsert_assets
  Scenario: A plan with any conflict is CONFLICT listing them, and nothing is written
    Given an "edit" token owned by a "user"
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"]},{"text":"zed","segments":["c","zz"]}]}
    Then the result is an error "CONFLICT"
    And the error details should include "segments.1"
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result is an error "NOT_FOUND"

  @tool:library_upsert_assets
  Scenario: A matching expectedPlanHash applies; a library edited since the dry run is CONFLICT and writes nothing
    Given an "edit" token owned by a "user"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[{"text":"ba"},{"text":"be"}]}
    And I remember the result field "planHash" as "reviewed"
    And I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","dryRun":false,"expectedPlanHash":"{{reviewed}}","items":[{"text":"ba"},{"text":"be"}]}
    Then the result "applied" equals true
    And the result "created" has 2 items
    When I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","items":[{"text":"bi"},{"text":"bo"}]}
    And I remember the result field "planHash" as "stale"
    And an admin sends POST "/api/syllables" with {"languageCode":"en","text":"bo"}
    And I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","dryRun":false,"expectedPlanHash":"{{stale}}","items":[{"text":"bi"},{"text":"bo"}]}
    Then the result is an error "CONFLICT"
    And the error message should include "dryRun true"
    When I call the tool "library_get_asset" with {"key":"en.syllable.bi"}
    Then the result is an error "NOT_FOUND"

  @tool:library_upsert_assets
  Scenario: A matched word edited after the hash check is not overwritten, and the apply is CONFLICT
    Given an "edit" token owned by a "user"
    And I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a pet"}]}
    And I remember the result field "created.0.id" as "cat"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a feline"}]}
    And I remember the result field "planHash" as "reviewed"
    And an admin edits "/api/words/{{cat}}" with {"gloss":"edited in the CMS"} when the upsert opens its transaction
    And I call the tool "library_upsert_assets" with {"language":"en","type":"word","dryRun":false,"expectedPlanHash":"{{reviewed}}","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a feline"}]}
    Then the result is an error "CONFLICT"
    And the error message should include "dry run again"
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result "gloss" equals "edited in the CMS"

  @tool:library_upsert_assets
  Scenario: Two applies at once on one language: one wins, the other is CONFLICT and nothing is lost
    Given an "edit" token owned by a "user"
    And I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"a pet"}]}
    When I apply these two upserts at once: {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"first"}]} || {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"],"gloss":"second"}]}
    Then exactly one of the two upserts applied and the other is an error "CONFLICT"
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result "gloss" equals "{{winnerGloss}}"

  @tool:library_upsert_assets
  Scenario: Applying without expectedPlanHash is VALIDATION and writes nothing
    Given an "edit" token owned by a "user"
    When I call the tool "library_upsert_assets" with {"language":"en","type":"syllable","dryRun":false,"items":[{"text":"ba"}]}
    Then the result is an error "VALIDATION"
    And the error message should include "run a dry run first and pass its planHash"
    When I call the tool "library_get_asset" with {"key":"en.syllable.ba"}
    Then the result is an error "NOT_FOUND"

  @tool:library_upsert_assets
  Scenario: A failure at the third registry entry rolls everything back, registry rows included
    Given an "edit" token owned by a "user"
    And the registry fails after registering 3 rows
    When I apply the upsert {"language":"en","type":"syllable","items":[{"text":"ba"},{"text":"be"},{"text":"bi"},{"text":"bo"}]}
    Then the result is an error "INTERNAL"
    When I call the tool "library_get_summary" with {"language":"en"}
    Then the result "counts.syllable.total" equals 0
    When I call the tool "library_get_asset" with {"key":"en.syllable.ba"}
    Then the result is an error "NOT_FOUND"
    And the registry has no syllable rows in "en"

  @tool:library_upsert_assets
  Scenario Outline: A failure after the step <step> undoes the steps before it
    Given an "edit" token owned by a "user"
    And the upsert fails after the step "<step>"
    When I apply the upsert {"language":"en","type":"word","items":[{"text":"cat","segments":["c","a","t"]},{"text":"act","segments":["a","c","t"]}]}
    Then the result is an error "INTERNAL"
    When I call the tool "library_get_summary" with {"language":"en"}
    Then the result "counts.word.total" equals 0
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result is an error "NOT_FOUND"
    And the registry has no word rows in "en"

    Examples:
      | step                   |
      | lockAndReplan          |
      | resolveReferences      |
      | writeAssets            |
      | writeSoundsAndSegments |
      | writeRegistryEntries   |
      | collectTouched         |

  @tool:library_upsert_assets
  Scenario: A failure while changing existing graphemes rolls back the sounds and the touch
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_snapshot" with {"language":"en"}
    And the upsert fails after the step "writeRegistryEntries"
    When I apply the upsert {"language":"en","type":"grapheme","items":[{"text":"a","notes":"vowel","sounds":["c"]},{"text":"sh","sounds":["a"]}]}
    Then the result is an error "INTERNAL"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.a"}
    Then the result "detail.sounds" has 1 items
    And the result "detail.notes" equals ""
    When I call the tool "library_create_snapshot" with {"language":"en"}
    Then the result "unchanged" equals true

  @tool:library_upsert_assets
  Scenario: The write log carries every affected asset id and no item text
    Given an "edit" token owned by a "user"
    When I apply the upsert {"language":"en","type":"syllable","items":[{"text":"ba"},{"text":"be"}]}
    And I remember the result field "created.0.id" as "one"
    And I remember the result field "created.1.id" as "two"
    Then the app should have logged 1 "mcp tool write" lines touching "{{one}}"
    And the app should have logged 1 "mcp tool write" lines touching "{{two}}"
    And no log line should contain "\"ba\""

  @tool:library_upsert_assets
  Scenario: An upload token cannot apply
    Given an "upload" token owned by an "admin"
    When I apply the upsert {"language":"en","type":"syllable","items":[{"text":"ba"}]}
    Then the result is an error "FORBIDDEN"
