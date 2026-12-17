Feature: The apps feature's reference port sends each kind to its owner (Git Issue #114)
  `src/app.ts` composes the port from phonics' projector (graphemes, words, sounds) and the library's (syllables,
  sentences). Each owner is asked only for its own kinds, and a kind neither owns is a clear error, not a phonics lookup.

  Scenario: Graphemes, words and sounds go to phonics, syllables and sentences to the library, in one map
    When the port projects the references "grapheme:g1, word:w1, sound:s1, syllable:y1, sentence:n1"
    Then phonics should have been asked for "grapheme:g1, word:w1, sound:s1"
    And the library should have been asked for "syllable:y1, sentence:n1"
    And the answer should hold "grapheme:g1, word:w1, sound:s1, syllable:y1, sentence:n1"

  Scenario: A reference of an unknown kind is refused, naming it, and neither owner is asked
    When the port projects the references "word:w1, ui_text:u1"
    Then the projection should fail with "Unknown reference kind \"ui_text\" (allowed: grapheme, word, sound, syllable, sentence)"
    And phonics should have been asked for nothing
    And the library should have been asked for nothing
