Feature: Phonics repository contract
  Every PhonicsRepository implementation (the mock and Postgres) behaves the same, starting from the base seed:
  English letters a–z, each a grapheme with one sound of the phoneme labelled with the letter.

  Background:
    Given a phonics repository seeded with the base seed

  Scenario: The base seed holds English a–z, one sound each
    Then the "en" grapheme texts should be "a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p, q, r, s, t, u, v, w, x, y, z"
    And the "en" phoneme labels should be "a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p, q, r, s, t, u, v, w, x, y, z"
    And the grapheme "c" in "en" should have the sounds "c"
    And the "fr" grapheme texts should be ""
    And "en" should count 52 phonics items
    And "fr" should count 0 phonics items

  Scenario: Graphemes are unique per language, case-sensitively, and listed locale-aware
    When I insert the grapheme "sh" in "en"
    Then the write should return the grapheme "sh"
    When I insert the grapheme "sh" in "en"
    Then the write should report "taken"
    When I insert the grapheme "é" in "fr"
    And I insert the grapheme "B" in "fr"
    And I insert the grapheme "e" in "fr"
    And I insert the grapheme "b" in "fr"
    And I insert the grapheme "sh" in "fr"
    Then the "fr" grapheme texts should be "b, B, e, é, sh"
    And "fr" should count 5 phonics items

  Scenario: Two simultaneous inserts of one grapheme text: exactly one wins
    When two requests insert the grapheme "th" in "en" at the same time
    Then exactly one insert should succeed

  Scenario: Updating a grapheme
    When I set the notes of the grapheme "a" in "en" to "as in apple"
    Then the write should return the grapheme "a"
    And the grapheme "a" in "en" should have the notes "as in apple"
    When I rename the grapheme "a" in "en" to "ah"
    Then the write should return the grapheme "ah"
    When I rename the grapheme "ah" in "en" to "b"
    Then the write should report "taken"
    When I update the grapheme "ah" in "en" with nothing
    Then the write should return the grapheme "ah"
    When I rename an unknown grapheme to "zz"
    Then the write should report "not-found"

  Scenario: Phonemes are unique per language and listed by label
    When I insert the phoneme "/k/" in "en"
    Then the write should return the phoneme "/k/"
    When I insert the phoneme "/k/" in "en"
    Then the write should report "taken"
    When I insert the phoneme "A" in "en"
    Then the write should return the phoneme "A"
    When I insert the phoneme "u" in "fr"
    And I insert the phoneme "/y/" in "fr"
    Then the "fr" phoneme labels should be "/y/, u"

  Scenario: Updating a phoneme
    When I set the IPA of the phoneme "a" in "en" to "æ"
    Then the write should return the phoneme "a" with the IPA "æ"
    When I set the IPA of the phoneme "a" in "en" to nothing
    Then the write should return the phoneme "a" with no IPA
    When I relabel the phoneme "a" in "en" to "b"
    Then the write should report "taken"
    When I update the phoneme "a" in "en" with nothing
    Then the write should return the phoneme "a" with no IPA
    When I relabel an unknown phoneme to "zz"
    Then the write should report "not-found"

  Scenario: A phoneme used by a sound cannot be deleted
    When I delete the phoneme "a" in "en"
    Then the write should report "in-use"
    When I insert the phoneme "/k/" in "en"
    And I delete the phoneme "/k/" in "en"
    Then the write should return the phoneme "/k/"
    And the "en" phoneme labels should not include "/k/"
    When I delete an unknown phoneme
    Then the write should report "not-found"

  Scenario: Sounds link a grapheme to a phoneme once, in sort order
    Given the phoneme "/s/" in "en"
    When I add the sound "/s/" to the grapheme "c" in "en" with sort order 1
    Then the write should return a sound of the phoneme "/s/"
    And the grapheme "c" in "en" should have the sounds "c, /s/"
    When I add the sound "/s/" to the grapheme "c" in "en" with sort order 2
    Then the write should report "taken"
    When I add a sound of an unknown phoneme to the grapheme "c" in "en"
    Then the write should report "missing"
    When I add the sound "/s/" to an unknown grapheme
    Then the write should report "missing"

  Scenario: Sounds with equal sort orders keep their creation order
    Given the phoneme "/s/" in "en"
    When I add the sound "/s/" to the grapheme "c" in "en" with sort order 0
    Then the grapheme "c" in "en" should have the sounds "c, /s/"
    When I move the sound "c" of the grapheme "c" in "en" to sort order 5
    Then the grapheme "c" in "en" should have the sounds "/s/, c"

  Scenario: Updating a sound
    Given the phoneme "/s/" in "en"
    And the phoneme "/k/" in "en"
    When I add the sound "/s/" to the grapheme "c" in "en" with sort order 1
    And I relink the sound "/s/" of the grapheme "c" in "en" to the phoneme "/k/"
    Then the write should return a sound of the phoneme "/k/"
    And the grapheme "c" in "en" should have the sounds "c, /k/"
    When I relink the sound "/k/" of the grapheme "c" in "en" to the phoneme "c"
    Then the write should report "taken"
    When I relink the sound "/k/" of the grapheme "c" in "en" to an unknown phoneme
    Then the write should report "missing"
    When I update the sound "/k/" of the grapheme "c" in "en" with nothing
    Then the write should return a sound of the phoneme "/k/"
    When I move an unknown sound to sort order 3
    Then the write should report "not-found"

  Scenario: Deleting a sound
    When I delete the sound "c" of the grapheme "c" in "en"
    Then the write should return a sound of the phoneme "c"
    And the grapheme "c" in "en" should have the sounds ""
    And the phoneme "c" in "en" can now be deleted
    When I delete an unknown sound
    Then the write should report "not-found"

  Scenario: Deleting a grapheme deletes its sounds
    Given the phoneme "/s/" in "en"
    And I add the sound "/s/" to the grapheme "c" in "en" with sort order 1
    When I delete the grapheme "c" in "en"
    Then the write should return the grapheme "c" with the sounds "c, /s/"
    And the grapheme "c" in "en" should not exist
    And the phoneme "/s/" in "en" can now be deleted
    And "en" should count 51 phonics items
    When I delete an unknown grapheme
    Then the write should report "not-found"

  Scenario: A word keeps its segments in order, repeats included
    When I insert the word "cat" in "en" with the sounds "c, a, t"
    Then the write should return the word "cat"
    And the word "cat" in "en" should have the segments "c, a, t"
    When I insert the word "dad" in "en" with the sounds "d, a, d"
    Then the word "dad" in "en" should have the segments "d, a, d"
    When I insert the word "hmm" in "en" with no sounds
    Then the word "hmm" in "en" should have the segments ""
    And the "en" word texts should be "cat, dad, hmm"
    And "en" should count 55 phonics items

  Scenario: A word stores its gloss and tags; an empty tag list is stored as none (spec 019)
    When I insert the word "kitabu" in "en" with the gloss "book" and the tags "noun, school"
    Then the word "kitabu" in "en" should have the gloss "book" and the tags "noun, school"
    When I update the word "kitabu" in "en" with the gloss "a book" and the tags "noun"
    Then the word "kitabu" in "en" should have the gloss "a book" and the tags "noun"
    When I update the word "kitabu" in "en" with the gloss "" and the tags ""
    Then the word "kitabu" in "en" should have the gloss "" and the tags ""
    When I insert the word "plain" in "en" with the sounds ""
    Then the word "plain" in "en" should have the gloss "" and the tags ""

  Scenario: A file's fingerprint is written with its key and cleared with it (spec 019)
    Given the word "cat" in "en" with the sounds "c, a, t"
    When I attach the file "words/w/audio.mp3" with the fingerprint "fp-word" to the word "cat" in "en"
    Then the word "cat" in "en" should have the key "words/w/audio.mp3" and the fingerprint "fp-word"
    When I clear the file of the word "cat" in "en"
    Then the word "cat" in "en" should have the key "" and the fingerprint ""
    When I attach the file "s/audio.mp3" with the fingerprint "fp-sound" to the sound "c" in "en"
    Then the sound "c" in "en" should have the key "s/audio.mp3" and the fingerprint "fp-sound"
    When I clear the file of the sound "c" in "en"
    Then the sound "c" in "en" should have the key "" and the fingerprint ""
    When I attach the file "g/image.png" with the fingerprint "fp-image" to the grapheme image "c" in "en"
    Then the grapheme image "c" in "en" should have the key "g/image.png" and the fingerprint "fp-image"
    When I clear the file of the grapheme image "c" in "en"
    Then the grapheme image "c" in "en" should have the key "" and the fingerprint ""

  Scenario: Words are unique per language, case-sensitively
    Given the word "cat" in "en" with the sounds "c, a, t"
    When I insert the word "cat" in "en" with the sounds "c, a, t"
    Then the write should report "taken"
    When I insert the word "Cat" in "en" with the sounds "c, a, t"
    Then the write should return the word "Cat"
    And the "en" word texts should be "cat, Cat"

  Scenario: A word with a sound that is gone is refused
    When I insert the word "cot" in "en" with the sounds "c" and an unknown sound
    Then the write should report "missing"
    And the "en" word texts should be ""

  Scenario: Updating a word replaces its segments
    Given the word "cat" in "en" with the sounds "c, a, t"
    When I replace the segments of the word "cat" in "en" with the sounds "b, a, t"
    Then the write should return the word "cat"
    And the word "cat" in "en" should have the segments "b, a, t"
    When I rename the word "cat" in "en" to "bat"
    Then the write should return the word "bat"
    And the word "bat" in "en" should have the segments "b, a, t"
    When I replace the segments of the word "bat" in "en" with the sounds "b" and an unknown sound
    Then the write should report "missing"
    And the word "bat" in "en" should have the segments "b, a, t"
    When I update the word "bat" in "en" with nothing
    Then the write should return the word "bat"
    When I rename an unknown word to "zz"
    Then the write should report "not-found"

  Scenario: Renaming a word to a taken text is refused
    Given the word "cat" in "en" with the sounds "c, a, t"
    And the word "bat" in "en" with the sounds "b, a, t"
    When I rename the word "bat" in "en" to "cat"
    Then the write should report "taken"

  Scenario: Sounds and graphemes used by a word cannot be deleted
    Given the word "cat" in "en" with the sounds "c, a, t"
    When I delete the sound "t" of the grapheme "t" in "en"
    Then the write should report "in-use"
    When I delete the grapheme "c" in "en"
    Then the write should report "in-use"
    And the grapheme "c" in "en" should have the sounds "c"

  Scenario: Which referenced rows exist, in any language, is one question (Git Issue #57)
    Given the word "cat" in "en" with the sounds "c, a, t"
    When I ask which exist of the grapheme "c", its sound "c" and the word "cat" in "en", with 1500 unknown ids of each kind
    Then exactly those 3 should exist

  Scenario: Deleting a word deletes its segments
    Given the word "cat" in "en" with the sounds "c, a, t"
    When I delete the word "cat" in "en"
    Then the write should return the deleted word "cat"
    And the "en" word texts should be ""
    When I delete the sound "t" of the grapheme "t" in "en"
    Then the write should return a sound of the phoneme "t"
    When I delete an unknown word
    Then the write should report "not-found"

  Scenario: A sound deleted while a word is created with it: one of them is refused
    When a word "tap" in "en" with the sounds "t, a, p" is inserted while the sound "t" of the grapheme "t" is deleted
    Then either the word or the delete should have been refused
