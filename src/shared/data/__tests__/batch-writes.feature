Feature: Batch writes and the unit of work (spec 021, T024)
  The narrow batch writes of the phonics and text asset repositories write only their own table, take the unit's
  transaction handle and stop at the first item that cannot be written with a typed error. The unit of work commits
  when its function resolves and undoes every write made through its handle when it rejects, registry writes included.
  Seed: English graphemes a-z with a phoneme and a sound each (52 registry assets).

  Background:
    Given a repository rig for batch writes

  Scenario: Each committed batch write changes its own table and leaves no registry row
    When I commit each of these batch writes in a unit of its own
      | write                | items                                                                 |
      | insertPhonemes       | [{"label":"ʃ"},{"label":"ʒ"}]                                         |
      | insertGraphemes      | [{"text":"sh"},{"text":"zh"}]                                         |
      | insertGraphemeSounds | [{"grapheme":"sh","phoneme":"ʃ"},{"grapheme":"zh","phoneme":"ʒ"}]   |
      | insertWords          | [{"text":"shoe"}]                                                     |
      | insertWordSegments   | [{"word":"shoe","sounds":["sh/ʃ","sh/ʃ"]}]                            |
      | insertSyllables      | [{"text":"ba"},{"text":"be"}]                                         |
      | insertSentences      | [{"text":"a b"}]                                                      |
      | updatePhonemes       | [{"phoneme":"ʃ","ipa":"ʃ"}]                                           |
      | updateGraphemes      | [{"grapheme":"sh","notes":"digraph"}]                                 |
      | updateWords          | [{"word":"shoe","gloss":"footwear","tags":["noun"]}]                  |
      | updateSyllables      | [{"syllable":"ba","text":"bo"}]                                       |
      | updateSentences      | [{"sentence":"a b","gloss":"letters"}]                                |
    Then every write changed only its own table
    And the language "en" has 2 more phonemes, 2 more graphemes, 1 word, 2 syllables and 1 sentence
    And the word "shoe" has 2 segments
    And the phoneme "ʃ" has ipa "ʃ"
    And the grapheme "sh" has notes "digraph"
    And the word "shoe" has gloss "footwear"
    And the syllable "bo" exists
    And the sentence "a b" has gloss "letters"
    And the registry still has 52 rows in "en"

  Scenario: A batch write inside a unit that is rolled back leaves nothing
    When I run a unit that fails after these batch writes
      | write              | items                                                                 |
      | insertPhonemes     | [{"label":"ʃ"}]                                                       |
      | insertGraphemes    | [{"text":"sh"}]                                                       |
      | insertGraphemeSounds | [{"grapheme":"sh","phoneme":"ʃ"}]                                   |
      | insertWords        | [{"text":"shoe"}]                                                     |
      | insertWordSegments | [{"word":"shoe","sounds":["sh/ʃ"]}]                                   |
      | insertSyllables    | [{"text":"ba"}]                                                       |
      | insertSentences    | [{"text":"a b"}]                                                      |
    Then the unit was rolled back
    And the language "en" has 0 more phonemes, 0 more graphemes, 0 words, 0 syllables and 0 sentences
    And the registry still has 52 rows in "en"

  Scenario: A registry write in the same unit is undone with the batch writes
    When I run a unit that registers the new rows in the registry and then fails
    Then the unit was rolled back
    And the registry still has 52 rows in "en"
    And the language "en" has 0 more phonemes, 0 more graphemes, 0 words, 0 syllables and 0 sentences

  Scenario: A registry write in the same unit that commits is kept
    When I run a unit that registers the new rows in the registry and commits
    Then the unit committed
    And the registry has 2 more rows in "en"

  Scenario Outline: A batch write that cannot write item n throws a typed BatchError and nothing stays
    Given the batch rows "ʃ" phoneme, "sh" grapheme, "shoe" word, "ba" syllable and "a b" sentence exist
    When I run a unit that commits these batch writes
      | write   | items   |
      | <write> | <items> |
    Then the unit was rolled back with a batch error at item <index> because "<reason>"
    And the language "en" has 0 more phonemes, 0 more graphemes, 0 words, 0 syllables and 0 sentences

    Examples:
      | write                | items                                                                      | index | reason     |
      | insertPhonemes       | [{"label":"ʒ"},{"label":"ʃ"}]                                              | 1     | taken      |
      | insertPhonemes       | [{"label":"ʒ","language":"zz"}]                                            | 0     | no-language |
      | updatePhonemes       | [{"phoneme":"ʃ","ipa":"x"},{"missingPhoneme":true}]                        | 1     | not-found  |
      | updatePhonemes       | [{"phoneme":"ʃ","label":"a"}]                                              | 0     | taken      |
      | insertGraphemes      | [{"text":"zh"},{"text":"sh"}]                                              | 1     | taken      |
      | updateGraphemes      | [{"missingGrapheme":true}]                                                 | 0     | not-found  |
      | insertGraphemeSounds | [{"grapheme":"sh","phoneme":"ʃ"}]                                          | 0     | taken      |
      | insertGraphemeSounds | [{"grapheme":"sh","missingPhoneme":true}]                                  | 0     | missing    |
      | insertWords          | [{"text":"shoe"}]                                                          | 0     | taken      |
      | updateWords          | [{"missingWord":true}]                                                     | 0     | not-found  |
      | insertWordSegments   | [{"word":"shoe","sounds":["missing"]}]                                     | 0     | missing    |
      | insertWordSegments   | [{"missingWord":true,"sounds":[]}]                                         | 0     | not-found  |
      | insertSyllables      | [{"text":"bi"},{"text":"ba"}]                                              | 1     | taken      |
      | insertSyllables      | [{"text":"bi","language":"zz"}]                                            | 0     | no-language |
      | updateSyllables      | [{"missingSyllable":true}]                                                 | 0     | not-found  |
      | insertSentences      | [{"text":"a b"}]                                                           | 0     | taken      |
      | updateSentences      | [{"missingSentence":true}]                                                 | 0     | not-found  |

  Scenario: The existing single-row writes still register their asset
    When I create a phoneme "ʃ" through the single-row repository method
    Then the registry has 1 more rows in "en"

  Scenario: Two batches over the same language run one after the other without deadlock
    When two units each insert 20 graphemes of their own at the same time
    Then both units committed
    And the language "en" has 0 more phonemes, 40 more graphemes, 0 words, 0 syllables and 0 sentences

  Scenario: The next sound order follows the highest existing sortOrder
    Given the batch rows "ʃ" phoneme, "sh" grapheme, "shoe" word, "ba" syllable and "a b" sentence exist
    When I add a grapheme "zh" with no sounds and a sound of "sh" with sortOrder 7
    Then the next sound orders in a unit are 8 for "sh" and none for "zh"

  Scenario: Locking rows in a unit writes nothing, for rows that exist and rows that do not
    Given the batch rows "ʃ" phoneme, "sh" grapheme, "shoe" word, "ba" syllable and "a b" sentence exist
    When I lock the batch rows and an unknown id in a unit
    Then the unit committed
    And the language "en" has 0 more phonemes, 0 more graphemes, 0 words, 0 syllables and 0 sentences
    And the registry still has 52 rows in "en"

  Scenario: A unit that asks for the language lock without waiting is refused while another unit holds it
    When one unit holds the language lock and a second unit asks for it without waiting
    Then the second unit was refused as busy
    And a third unit that asks for the lock without waiting runs once the first has ended

  Scenario: A unit that asks for the language lock without waiting is refused while a waiting unit holds it (CLT-163)
    When a unit that waited for the language lock holds it and a second unit asks for it without waiting
    Then the second unit was refused as busy
    And a third unit that asks for the lock without waiting runs once the first has ended
