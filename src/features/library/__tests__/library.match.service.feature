Feature: Match a library reference in another language by its library key (Git Issue #55, R-57)
  A language version of a gameplay document is filled from the target language's library: a letter, word, syllable
  or sentence matches the target item of the same type whose library key has the same slug (the key is assigned once
  from the text and never rewritten, so a word seeded from English and then translated keeps it). A sound matches the
  target sound of the same-key letter and the same-key phoneme. Anything else is missing, with the source item's
  text when there is one. A key with a collision suffix (`-2`, `-3`, … given by creation order) on either side, or a
  slug several target items share, is not matched by itself: it needs a choice among the candidates, and only the
  caller's choice fills it. A filled reference carries both texts, so a reviewer can check the pairing. Through the
  mock library registry and a fake store of sounds.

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

  Scenario: A phoneme written between slashes is labelled with one pair of slashes
    Given the grapheme "c" in "en" as "c"
    And the phoneme "/k/" in "en" as "/k/"
    And the sound "c-k" of "c" with "/k/"
    When I match "sound c-k" from "en" to "fr"
    Then "sound c-k" should be missing with the label "c /k/"

  Scenario: Several sounds are matched with one read of each language's sounds
    Given the grapheme "a" in "en" as "a"
    And the grapheme "b" in "en" as "b"
    And the phoneme "a" in "en" as "/a/"
    And the phoneme "b" in "en" as "/b/"
    And the sound "a-a" of "a" with "/a/"
    And the sound "b-b" of "b" with "/b/"
    And the grapheme "a" in "fr" as "fr-a"
    And the grapheme "b" in "fr" as "fr-b"
    And the phoneme "a" in "fr" as "fr-/a/"
    And the phoneme "b" in "fr" as "fr-/b/"
    And the sound "fr-a-a" of "fr-a" with "fr-/a/"
    And the sound "fr-b-b" of "fr-b" with "fr-/b/"
    When I match "sound a-a, sound b-b, sound a-a" from "en" to "fr"
    Then "sound a-a" should match "fr-a-a"
    And "sound b-b" should match "fr-b-b"
    And the sounds should have been read 2 times

  Scenario: A match carries the source item's text and the target item's text, for a reviewer to check the pairing
    Given the word "cat" in "en" as "cat"
    And the word "cat" in "fr" as "chat"
    And "chat" is reworded to "chat (animal)"
    When I match "word cat" from "en" to "fr"
    Then "word cat" should be filled with "chat" from "cat" to "chat (animal)"

  Scenario: A source key with a collision suffix is not matched by itself: it needs a choice
    Given the word "bat" in "en" as "bat-animal"
    And the word "bat" in "en" as "bat-sport"
    And the word "bat" in "fr" as "chauve-souris"
    When I match "word bat-animal, word bat-sport" from "en" to "fr"
    Then "word bat-animal" should match "chauve-souris"
    And "word bat-sport" should need a choice for "bat" among "chauve-souris"

  Scenario: Several target items of the slug need a choice, even for a source key without a suffix
    Given the word "bat" in "en" as "bat"
    And the word "bat" in "fr" as "chauve-souris"
    And the word "bat" in "fr" as "batte"
    When I match "word bat" from "en" to "fr"
    Then "word bat" should need a choice for "bat" among "chauve-souris, batte"

  Scenario: A target found only through a suffixed key needs a choice
    Given the word "cat" in "en" as "cat"
    And the word "cat" in "fr" as "old"
    And the word "cat" in "fr" as "chat"
    And "old" is deleted
    When I match "word cat" from "en" to "fr"
    Then "word cat" should need a choice for "cat" among "chat"

  Scenario: A sound whose target letter has a collision needs a choice among the target sounds
    Given the grapheme "a" in "en" as "a"
    And the phoneme "a" in "en" as "/a/"
    And the sound "a-a" of "a" with "/a/"
    And the grapheme "a" in "fr" as "fr-a"
    And the grapheme "a" in "fr" as "fr-a2"
    And the phoneme "a" in "fr" as "fr-/a/"
    And the sound "fr-a2-a" of "fr-a2" with "fr-/a/"
    And the sound "fr-a-a" of "fr-a" with "fr-/a/"
    When I match "sound a-a" from "en" to "fr"
    Then "sound a-a" should need a choice for "a /a/" among "fr-a-a, fr-a2-a"

  Scenario: The caller's choice is taken as given, with both texts
    Given the word "bat" in "en" as "bat-animal"
    And the word "bat" in "en" as "bat-sport"
    And the word "batte" in "fr" as "batte"
    When I match "word bat-sport" from "en" to "fr" choosing "batte" for "word bat-sport"
    Then "word bat-sport" should be chosen as "batte" from "bat" to "batte"
