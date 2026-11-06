Feature: Fingerprints (spec 019)
  Pure SHA-256 fingerprints over stored data and stored-object metadata. Nothing here reads a file.

  Scenario: Canonical JSON sorts keys at every level
    Then the canonical JSON of {"b":1,"a":{"d":[3,{"z":1,"y":2}],"c":null}} should be {"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}

  Scenario: Key order never changes a content fingerprint
    Then a word fingerprint for "kitabu" is the same however the data is ordered
    And a word fingerprint changes with the text, the gloss, the tags and the segments

  Scenario: Missing tags and an empty list are the same content
    Then a word with null tags and a word with no tags have the same fingerprint

  Scenario: Each content formula covers exactly its fields
    Then the grapheme, phoneme, syllable and sentence fingerprints change only with their own fields

  Scenario: A file fingerprint comes from stored metadata
    Then the audio fingerprint of "words/w1/audio.mp3" typed "audio/mpeg" of 5 bytes with checksum "sha256:abc" is the SHA-256 of "audio|words/w1/audio.mp3|audio/mpeg|5|sha256:abc"
    And the image fingerprint uses the prefix "image|"
    And a different checksum or size gives a different fingerprint

  Scenario: A file stored before fingerprints existed falls back to the legacy formula
    Then the legacy fingerprint of key "words/w1/audio.mp3" typed "audio/mpeg" updated at "2026-01-02T03:04:05.000Z" is the SHA-256 of "legacy|words/w1/audio.mp3|audio/mpeg|2026-01-02T03:04:05.000Z"

  Scenario: A grapheme's audio fingerprint combines its sounds' in order
    Then a grapheme whose sounds have no audio has a null audio fingerprint
    And a grapheme with audio on one of two sounds has a fingerprint that depends on the sound order

  Scenario: A snapshot digest ignores the order of the items
    Then the snapshot digest is the same for items in any order and changes with any fingerprint
