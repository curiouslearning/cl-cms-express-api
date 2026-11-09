Feature: Grapheme and word tools, with word segment reference forms (spec 021, T019, assumption A1)
  A word's segments are sounds in storage (word_segments.sound_id). The tools accept them as a sound id, a grapheme
  (id or text) or { grapheme, phoneme }; a reference resolver turns each into the sound id.
  Seed: English graphemes a-z (10000000-...NN, NN = 01 for a, 03 for c, 20 for t), phonemes 20000000-...NN and one
  sound each 30000000-...NN.

  @tool:library_create_asset
  Scenario: A grapheme is created with notes, updated and deleted
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"sh","notes":"digraph"}
    Then the result "key" equals "en.grapheme.sh"
    And the result "notes" equals "digraph"
    And the result "sounds" has 0 items
    And the result "hasImage" equals false
    And I remember the result field "id" as "sh"
    When I call the tool "library_update_asset" with {"id":"{{sh}}","notes":"two letters"}
    Then the result "notes" equals "two letters"
    When I call the tool "library_update_asset" with {"key":"en.grapheme.sh","text":"SH"}
    Then the result "text" equals "SH"
    And the result "key" equals "en.grapheme.sh"
    When I call the tool "library_delete_asset" with {"id":"{{sh}}"}
    Then the result "deleted" equals true

  @tool:library_create_asset
  Scenario: A duplicate grapheme and fields of another type are errors
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"c"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"sh","gloss":"x"}
    Then the result is an error "VALIDATION"

  @tool:library_create_asset
  Scenario Outline: A word's segments are accepted as sound ids, grapheme ids, grapheme text and pairs
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","gloss":"a pet","tags":["noun"],"segments":<segments>}
    Then the result is not an error
    And the result "key" equals "en.word.cat"
    And the result "gloss" equals "a pet"
    And the result "tags" equals ["noun"]
    And the result "segments" has 3 items
    And the result "segments.0.sound.id" equals "30000000-0000-4000-8000-000000000003"
    And the result "segments.1.sound.id" equals "30000000-0000-4000-8000-000000000001"
    And the result "segments.2.sound.graphemeText" equals "t"
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result "detail.segments.2.sound.id" equals "30000000-0000-4000-8000-000000000020"

    Examples:
      | segments |
      | ["30000000-0000-4000-8000-000000000003","30000000-0000-4000-8000-000000000001","30000000-0000-4000-8000-000000000020"] |
      | ["10000000-0000-4000-8000-000000000003","10000000-0000-4000-8000-000000000001","10000000-0000-4000-8000-000000000020"] |
      | ["c","a","t"] |
      | [{"grapheme":"c","phoneme":"c"},{"grapheme":"10000000-0000-4000-8000-000000000001"},"t"] |

  @tool:library_update_asset
  Scenario: A word's text, gloss, tags and segments are updated
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    And I remember the result field "id" as "cat"
    When I call the tool "library_update_asset" with {"id":"{{cat}}","segments":["a","t"],"gloss":"short"}
    Then the result "segments" has 2 items
    And the result "gloss" equals "short"
    And the result "key" equals "en.word.cat"
    When I call the tool "library_update_asset" with {"id":"{{cat}}","text":"at","tags":["x","y"],"gloss":null}
    Then the result "text" equals "at"
    And the result "tags" equals ["x","y"]
    And the result "gloss" equals null
    And the result "key" equals "en.word.cat"
    When I call the tool "library_update_asset" with {"id":"{{cat}}","segments":["a","zzz"]}
    Then the result is an error "VALIDATION"
    And the error message should include "segments.1"
    When I call the tool "library_update_asset" with {"id":"{{cat}}","notes":"x"}
    Then the result is an error "VALIDATION"

  @tool:library_create_asset
  Scenario: A grapheme with several sounds needs a phoneme, and the error lists its phonemes
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"θ"}
    And I remember the result field "id" as "theta"
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"ð"}
    And I remember the result field "id" as "eth"
    And I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"th"}
    And I remember the result field "id" as "th"
    And an admin sends POST "/api/graphemes/{{th}}/sounds" with {"phonemeId":"{{theta}}"}
    And an admin sends POST "/api/graphemes/{{th}}/sounds" with {"phonemeId":"{{eth}}"}
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"this","segments":["th","a"]}
    Then the result is an error "VALIDATION"
    And the error message should include "segments.0"
    And the error message should include "θ, ð"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"this","segments":[{"grapheme":"th","phoneme":"ð"},"a"]}
    Then the result "segments.0.sound.phoneme.label" equals "ð"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"that","segments":[{"grapheme":"th","phoneme":"q"}]}
    Then the result is an error "VALIDATION"
    And the error message should include "q"

  @tool:library_create_asset
  Scenario: An unknown grapheme or a grapheme without sounds is VALIDATION naming the segment index
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","zzz"]}
    Then the result is an error "VALIDATION"
    And the error message should include "segments.1"
    And the error message should include "zzz"
    When I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"nosound"}
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","nosound"]}
    Then the result is an error "VALIDATION"
    And the error message should include "no sounds"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":[]}
    Then the result is not an error

  @tool:library_create_asset
  Scenario: A word has at most 100 segments
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"long","segments":["a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a"]}
    Then the result is an error "VALIDATION"

  @tool:library_delete_asset
  Scenario: A grapheme whose sound a word uses cannot be deleted, as on REST
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    When I call the tool "library_delete_asset" with {"key":"en.grapheme.c"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_delete_asset" with {"key":"en.word.cat"}
    Then the result "deleted" equals true
    When I call the tool "library_delete_asset" with {"key":"en.grapheme.c"}
    Then the result "deleted" equals true

  @tool:library_delete_asset
  Scenario: A word that an app content uses is REFERENCED, with the usages
    Given an "edit" token owned by a "user"
    And an admin sends POST "/api/apps" with {"name":"Reference Game","url":"https://refs.example.org/","definition":{"format":"cms-definition/1","schemaVersion":"1.0.0","root":{"type":"object","fields":[{"key":"word","node":{"type":"reference","to":["word"]}}]}}}
    And I remember the REST response field "id" as "game"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    And I remember the result field "id" as "cat"
    And an admin sends POST "/api/apps/{{game}}/contents" with {"name":"Level 1","langCode":"en","data":{"word":{"type":"word","id":"{{cat}}"}}}
    When I call the tool "library_delete_asset" with {"id":"{{cat}}"}
    Then the result is an error "REFERENCED"
    And the error details should include "Level 1"
    And the error details should include "contentCount"
    When I call the tool "library_get_asset" with {"id":"{{cat}}"}
    Then the result is not an error

  @tool:library_create_asset
  Scenario: A word with many segments costs the same repository calls as a short one
    Given an "edit" token owned by a "user"
    When I start counting the phonics repository calls
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"short","segments":["a","b"]}
    Then I remember the phonics repository call count as "short"
    When I start counting the phonics repository calls
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"long","segments":["a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a","a"]}
    Then I remember the phonics repository call count as "long"
    And the phonics repository call counts "short" and "long" should be equal

  @tool:library_create_asset
  Scenario Outline: A phoneme in the pair form matches after NFC normalisation and trimming
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"<label>"}
    And I remember the result field "id" as "other"
    And I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"zz"}
    And I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.zz","phoneme":"e"}
    And I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.zz","phoneme":"{{other}}"}
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"zzz","segments":[{"grapheme":"zz","phoneme":"<sent>"}]}
    Then the result is not an error
    And the result "segments.0.sound.phoneme.label" equals "<label>"

    Examples:
      | label | sent                |
      | é     | e\u0301             |
      | ɑ̃     |  \u0251\u0303      |
      | t͡ʃ    | t\u0361\u0283 \u0020 |

  @tool:library_create_asset
  Scenario: Every unresolved segment is reported in one VALIDATION
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","zz","a","qq"]}
    Then the result is an error "VALIDATION"
    And the error details should include "segments.1: "
    And the error details should include "segments.3: "
    And the error message should include "segments.1"
    And the error message should include "segments.3"

  @tool:library_create_asset
  Scenario: A sound or grapheme that exists only in another language is VALIDATION naming the segment
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"sw","label":"kk"}
    And I call the tool "library_create_asset" with {"type":"grapheme","language":"sw","text":"kk"}
    And I call the tool "library_add_grapheme_sound" with {"key":"sw.grapheme.kk","phoneme":"kk"}
    And I remember the result field "id" as "swsound"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"bad","segments":["{{swsound}}"]}
    Then the result is an error "VALIDATION"
    And the error message should include "segments.0"
    When I call the tool "library_create_asset" with {"type":"word","language":"en","text":"bad","segments":["kk"]}
    Then the result is an error "VALIDATION"
    And the error message should include "segments.0"
    When I call the tool "library_create_asset" with {"type":"word","language":"sw","text":"ok","segments":["kk"]}
    Then the result is not an error

  @tool:library_create_asset
  Scenario: Pair forms resolve in a bounded number of repository calls, however many segments
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"ph"}
    And I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.ph","phoneme":"f"}
    And I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.ph","phoneme":"p"}
    When I start counting the phonics repository calls
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"two","segments":[{"grapheme":"ph","phoneme":"f"},{"grapheme":"a","phoneme":"a"}]}
    Then I remember the phonics repository call count as "short"
    When I start counting the phonics repository calls
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"many","segments":[{"grapheme":"ph","phoneme":"f"},{"grapheme":"a","phoneme":"a"},{"grapheme":"ph","phoneme":"p"},{"grapheme":"b","phoneme":"b"},{"grapheme":"ph","phoneme":"f"},{"grapheme":"c","phoneme":"c"},{"grapheme":"ph","phoneme":"p"},{"grapheme":"d","phoneme":"d"},{"grapheme":"ph","phoneme":"f"},{"grapheme":"e","phoneme":"e"}]}
    Then I remember the phonics repository call count as "many"
    And the phonics repository call counts "short" and "many" should be equal

  @tool:library_create_asset
  Scenario: The create tool tells the model about reading order, exact matching, language and key forms
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tool "library_create_asset" description should include "reading order"
    And the listed tool "library_create_asset" description should include "right-to-left"
    And the listed tool "library_create_asset" description should include "U+200E"
    And the listed tool "library_create_asset" description should include "ZWNJ"
    And the listed tool "library_create_asset" description should include "case-sensitive"
    And the listed tool "library_create_asset" description should include "languages_list"
    And the listed tool "library_create_asset" description should include "with several sounds needs the"
    And the listed tool "library_create_asset" description should include "grapheme.c-2"
    And the listed tool "library_upsert_assets" description should include "phonemes, then graphemes"
    And the listed tool "library_upsert_assets" description should include "reading order"
    And the listed tool "library_upsert_assets" description should include "case-sensitive"


  @tool:library_create_asset
  Scenario: A right-to-left word keeps its segments in logical order
    Given an "edit" token owned by a "user"
    And an admin sends POST "/api/languages" with {"code":"ar","displayName":"Arabic","script":"Arabic","direction":"rtl"}
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"ar","label":"b"}
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"ar","label":"t"}
    And I call the tool "library_create_asset" with {"type":"grapheme","language":"ar","text":"ب"}
    And I call the tool "library_create_asset" with {"type":"grapheme","language":"ar","text":"ت"}
    And I call the tool "library_add_grapheme_sound" with {"key":"ar.grapheme.ب","phoneme":"b"}
    And I call the tool "library_add_grapheme_sound" with {"key":"ar.grapheme.ت","phoneme":"t"}
    When I call the tool "library_create_asset" with {"type":"word","language":"ar","text":"بتب","segments":["ب","ت","ب"]}
    Then the result is not an error
    When I call the tool "library_get_asset" with {"key":"ar.word.بتب"}
    Then the result "detail.segments" has 3 items
    And the result "detail.segments.0.position" equals 0
    And the result "detail.segments.0.sound.graphemeText" equals "ب"
    And the result "detail.segments.1.sound.graphemeText" equals "ت"
    And the result "detail.segments.2.position" equals 2
    And the result "detail.segments.2.sound.graphemeText" equals "ب"

  @tool:library_create_asset
  Scenario: A decomposed grapheme and phoneme label are stored NFC and their composed twins are CONFLICT
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"é"}
    Then the result "text" equals "é"
    When I call the tool "library_create_asset" with {"type":"grapheme","language":"en","text":"é"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"é"}
    Then the result "label" equals "é"
    When I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"é"}
    Then the result is an error "CONFLICT"
