Feature: Asset registry repository (spec 019)
  The registry gives every library asset one row with a stable key, written inside the transaction of the asset's own
  write. The mock and Postgres implementations both pass these scenarios.

  Scenario: Keys are unique per language ("A" and "a" may coexist)
    When I register the word "A" in "sw" as "first"
    And I register the word "a" in "sw" as "second"
    And I register the word "a" in "en" as "third"
    Then the registry key of "first" should be "sw.word.a"
    And the registry key of "second" should be "sw.word.a-2"
    And the registry key of "third" should be "en.word.a"

  Scenario: Registering is idempotent on the id and keeps the first key
    When I register the word "kitabu" in "sw" as "book"
    And I register the word "other text" in "sw" as "book" again
    Then the registry key of "book" should be "sw.word.kitabu"
    And the registry should hold 1 row for "sw"
    And the registry text of "book" should be "kitabu"

  Scenario: Two registrations racing for the same text both succeed with different keys
    When I register the words "kitabu" and "kitabu" in "sw" at the same time
    Then the two racing keys should be "sw.word.kitabu" and "sw.word.kitabu-2"

  Scenario: Touching updates the text and fingerprints, bumps updatedAt and keeps the key
    Given I register the word "kitabu" in "sw" as "book"
    When I touch "book" with the text "kitabu kipya" and the fingerprints "c2" and "a2"
    Then the registry key of "book" should be "sw.word.kitabu"
    And the registry text of "book" should be "kitabu kipya"
    And the registry fingerprints of "book" should be "c2" and "a2"
    And the registry row "book" should have been updated after it was created

  Scenario: What a grapheme's audio fingerprint is made of is kept with it, and stays when the grapheme changes (Git Issue #39)
    Given I register the grapheme "a" in "sw" as "letter"
    Then the audio fingerprint "a1" should lead to nothing
    When I touch "letter" with the audio fingerprint "a1" made of the recordings "r1, r2"
    And I touch "letter" with the audio fingerprint "a2" made of the recordings "r3"
    Then the audio fingerprint "a1" should lead to the recordings "r1, r2"
    And the audio fingerprint "a2" should lead to the recordings "r3"
    When I touch "letter" with the audio fingerprint "a3" made of the recordings "r4" in a unit that then fails
    Then the audio fingerprint "a3" should lead to nothing

  Scenario: A live grapheme whose audio fingerprint nothing explains is listed until it is kept (Git Issue #39)
    Given I register the grapheme "a" in "sw" as "letter"
    And I register the grapheme "b" in "sw" as "gone"
    Then no grapheme of "sw" should lack what its audio is made of
    When I touch "letter" with the audio fingerprint "a1" made of unknown recordings
    And I touch "gone" with the audio fingerprint "a2" made of unknown recordings
    And I retire "gone"
    Then only "letter" of "sw" should lack what its audio is made of
    And no grapheme of "en" should lack what its audio is made of
    When I keep that the audio fingerprint "a1" of "letter" in "sw" is made of the recordings "r1, r2"
    Then no grapheme of "sw" should lack what its audio is made of
    And the audio fingerprint "a1" should lead to the recordings "r1, r2"
    When I keep that the audio fingerprint "a1" of "letter" in "sw" is made of the recordings "r9"
    Then the audio fingerprint "a1" should lead to the recordings "r1, r2"

  Scenario: Touching a missing or a retired asset fails
    When I touch an unknown asset
    Then the unit should have failed
    When I register the word "kitabu" in "sw" as "book"
    And I retire "book"
    And I touch "book" with the text "x" and the fingerprints "c" and "a"
    Then the unit should have failed

  Scenario: Live counts group the registry by language and asset type, and leave out retired rows and syllables
    When I register the grapheme "a" in "zu" as "g1"
    And I register the grapheme "b" in "zu" as "g2"
    And I register the phoneme "a" in "zu" as "p1"
    And I register the word "kitabu" in "zu" as "w1"
    And I register the word "nyumba" in "zu" as "w2"
    And I register the sentence "Habari" in "zu" as "s1"
    And I register the word "cat" in "xh" as "w3"
    And I register the syllable "ki" in "zu" as "y1"
    And I retire "w2"
    And I count the live assets of "xh,zu"
    Then the live counts should be "xh:word=1 zu:grapheme=2+phoneme=1+sentence=1+word=1"
    When I count the live assets of "xh"
    Then the live counts should be "xh:word=1"
    When I count the live assets of "zz"
    Then the live counts should be ""

  Scenario: A language with only syllables is absent from the live counts
    When I register the syllable "ki" in "xh" as "y1"
    And I count the live assets of "xh"
    Then the live counts should be ""

  Scenario: A retired row keeps its key reserved
    Given I register the word "kitabu" in "sw" as "book"
    When I retire "book"
    And I register the word "kitabu" in "sw" as "again"
    Then the registry row "book" should be retired
    And the registry key of "again" should be "sw.word.kitabu-2"

  Scenario: A live asset is found by its key, a retired or unknown key is not
    Given I register the word "kitabu" in "sw" as "book"
    And I register the word "meza" in "sw" as "table"
    Then finding the key "sw.word.kitabu" should give "book"
    And finding the key "sw.word.nothing" should give nothing
    When I retire "table"
    Then finding the key "sw.word.meza" should give nothing

  Scenario: Retiring an unknown asset fails
    When I retire an unknown asset
    Then the unit should have failed

  Scenario: Deleting a language's rows leaves other languages alone
    Given I register the word "a" in "sw" as "swahili"
    And I register the word "a" in "zz" as "other"
    When I delete the registry rows of "sw"
    Then the registry should hold 0 rows for "sw"
    And the registry should hold 1 row for "zz"
    When I register the word "a" in "sw" as "fresh"
    Then the registry key of "fresh" should be "sw.word.a"

  Scenario Outline: A unit that fails afterwards undoes its registry writes
    Given I register the word "kitabu" in "sw" as "book"
    When a unit does "<work>" and then fails
    Then the registry should be as it was before the unit

    Examples:
      | work                                |
      | register a new word                 |
      | touch the book                      |
      | retire the book                     |
      | delete the Swahili registry rows  |
