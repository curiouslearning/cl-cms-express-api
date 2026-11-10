Feature: The reference resolver (spec 021, T018)
  A reusable registry: each asset type registers the reference forms it accepts. References are collected first and
  looked up in one query per reference kind, never one per reference. Storage is unchanged: a word segment still
  stores a sound id.

  Background:
    Given a language "sw" with the graphemes and phonemes:
      | grapheme | sounds    |
      | a        | a         |
      | b        | b         |
      | th       | θ, ð      |
      | x        |           |
    And the syllables "ba" and "ma" and the sentences "Habari yako" and "Jina langu"

  Scenario Outline: A word segment is resolved to a sound id from each accepted form
    When I resolve the word segment <reference>
    Then it should resolve to the sound of "<grapheme>" with the phoneme "<phoneme>"

    Examples:
      | reference                                  | grapheme | phoneme |
      | the sound id of "b"                        | b        | b       |
      | the grapheme id of "a"                     | a        | a       |
      | the grapheme text "b"                      | b        | b       |
      | the pair {"grapheme":"b"}                  | b        | b       |
      | the pair {"grapheme":"th","phoneme":"ð"}   | th       | ð       |
      | the pair with the grapheme id of "th" and the phoneme id of "θ" | th | θ |

  Scenario: A grapheme with several sounds and no phoneme lists its phonemes
    When I resolve the word segment the grapheme text "th"
    Then it should be ambiguous between the phonemes "θ, ð"
    When I resolve the word segment the pair {"grapheme":"th"}
    Then it should be ambiguous between the phonemes "θ, ð"

  Scenario: Unknown references are not resolved, with the reason
    When I resolve the word segment the grapheme text "zzz"
    Then it should not resolve, saying "zzz"
    When I resolve the word segment the pair {"grapheme":"th","phoneme":"q"}
    Then it should not resolve, saying "q"
    When I resolve the word segment the pair {"grapheme":"x"}
    Then it should not resolve, saying "no sounds"
    When I resolve the word segment the value 42
    Then it should not resolve, saying "not a recognised form"

  Scenario Outline: A grapheme sound is a phoneme id or label
    When I resolve the grapheme sound <reference>
    Then it should resolve to the phoneme "<label>"

    Examples:
      | reference                   | label |
      | the phoneme label "θ"       | θ     |
      | the phoneme id of "ð"       | ð     |

  Scenario Outline: A syllable or a sentence is only identified, by id, key or text in the language
    When I resolve the <type> <reference>
    Then it should resolve to the <type> "<text>"

    Examples:
      | type     | reference                    | text         |
      | syllable | id of "ba"                   | ba           |
      | syllable | key "sw.syllable.ma"         | ma           |
      | syllable | text "ba"                    | ba           |
      | sentence | id of "Habari yako"          | Habari yako  |
      | sentence | key "sw.sentence.jina-langu" | Jina langu   |
      | sentence | text "Jina langu"            | Jina langu   |

  Scenario: An unknown syllable is not resolved
    When I resolve the syllable text "nope"
    Then it should not resolve, saying "nope"

  Scenario: A batch is looked up once per reference kind, whatever its size
    When I resolve 3 word segments of mixed forms
    And I count the lookups
    And I resolve 300 word segments of mixed forms
    Then the lookups of the large batch should equal those of the small one
    And the graphemes should have been fetched once for each batch
    And the phonemes should not have been fetched

  Scenario: Only the kinds a batch needs are fetched
    When I resolve a batch of 50 phoneme labels as grapheme sounds
    Then the phonemes should have been fetched once and the graphemes not at all

  Scenario: A new reference form is one registry entry
    Given a made-up form "initial-letter" registered for word segments that reads the graphemes
    When I resolve the word segment the made-up value "initial:b"
    Then it should resolve to the sound of "b" with the phoneme "b"
    And the graphemes should have been fetched once for each batch
