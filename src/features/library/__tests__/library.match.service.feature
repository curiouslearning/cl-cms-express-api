Feature: Match a library reference in another language by its library key (Git Issue #55, R-57)
  A language version of a gameplay document is filled from the target language's library: a letter, word, syllable
  or sentence matches the target item of the same type whose library key has the same slug (the key is assigned once
  from the text and never rewritten, so a word seeded from English and then translated keeps it). A sound matches the
  target sound of the same-key letter and the same-key phoneme. Anything else is missing, with the source item's
  text when there is one. Through the mock library registry and a fake store of sounds.

  Scenario Outline: A <type> matches the <type> of the same key in the target language
    Given the <type> "<text>" in "en" as "source"
    And the <type> "<text>" in "fr" as "target"
    When I match "<type> source" from "en" to "fr"
    Then "<type> source" should match "target"

    Examples:
      | type     | text          |
      | grapheme | a             |
      | word     | cat           |
      | syllable | ka            |
      | sentence | The cat sat.  |

  Scenario: A target reworded since it was seeded keeps its key, so it still matches
    Given the word "cat" in "en" as "cat"
    And the word "cat" in "fr" as "chat"
    And "chat" is reworded to "chat"
    When I match "word cat" from "en" to "fr"
    Then "word cat" should match "chat"

  Scenario: A source item with no target of the same key, or only a deleted one, is missing with its text
    Given the word "cat" in "en" as "cat"
    And the word "dog" in "en" as "dog"
    And the word "dog" in "fr" as "chien"
    And "chien" is deleted
    When I match "word cat, word dog" from "en" to "fr"
    Then "word cat" should be missing with the label "cat"
    And "word dog" should be missing with the label "dog"

  Scenario: A source id the source language does not have is missing with no label
    Given the word "cat" in "fr" as "chat"
    When I match "word chat, word unknown" from "en" to "fr"
    Then "word chat" should be missing with no label
    And "word unknown" should be missing with no label

  Scenario: A sound matches the target sound of the same-key letter and phoneme
    Given the grapheme "a" in "en" as "a"
    And the phoneme "a" in "en" as "/a/"
    And the sound "a-a" of "a" with "/a/"
    And the grapheme "a" in "fr" as "fr-a"
    And the phoneme "a" in "fr" as "fr-/a/"
    And the phoneme "ɑ" in "fr" as "fr-/ɑ/"
    And the sound "fr-a-ɑ" of "fr-a" with "fr-/ɑ/"
    And the sound "fr-a-a" of "fr-a" with "fr-/a/"
    When I match "sound a-a" from "en" to "fr"
    Then "sound a-a" should match "fr-a-a"

  Scenario: A sound whose target letter has no sound with that phoneme is missing, labelled with its letter and phoneme
    Given the grapheme "a" in "en" as "a"
    And the phoneme "a" in "en" as "/a/"
    And the sound "a-a" of "a" with "/a/"
    And the grapheme "a" in "fr" as "fr-a"
    When I match "sound a-a, sound unknown" from "en" to "fr"
    Then "sound a-a" should be missing with the label "a /a/"
    And "sound unknown" should be missing with no label
