Feature: Numbered recordings: every one that was served is kept (Git Issue #39, R-60)
  A recording that becomes the served one is recorded as the next version of its slot (a word, syllable or sentence, or
  a grapheme's sound) in the write that serves it, with its own file, who uploaded it, when and a note. Nothing overwrites
  or deletes a version's file. A served recording that nothing recorded (the previous image, a seed) is recorded first,
  its uploader unknown. The routes and the database are in the API and repository features.

  Background:
    Given an audio versions service with the word "w1" serving nothing

  Scenario: Each upload is the next version with its own file; the newest is served
    When "ed@example.org" uploads the recording "one" to the word "w1"
    And "di@example.org" uploads the recording "two" to the word "w1" with the note "less echo"
    Then the versions of "w1" should be:
      | version | current | file | uploadedBy     | note      |
      | 2       | true    | two  | di@example.org | less echo |
      | 1       | false   | one  | ed@example.org |           |
    And the word "w1" should serve the recording "two"
    And each version of "w1" should have its file under its own id
    And the registry entry of "w1" should have been touched 2 times

  Scenario: The same file uploaded twice is two versions
    When "ed@example.org" uploads the recording "one" to the word "w1"
    And "di@example.org" uploads the recording "one" to the word "w1"
    Then the versions of "w1" should be:
      | version | current | file | uploadedBy     | note |
      | 2       | true    | one  | di@example.org |      |
      | 1       | false   | one  | ed@example.org |      |

  Scenario Outline: A served recording that nothing recorded gets its version first, uploader unknown
    Given the word "w1" serves the recording "old" that nothing recorded
    When the versions of "w1" are <action>
    Then the versions of "w1" should be:
      | version | current | file | uploadedBy | note |
      | 1       | true    | old  |            |      |

    Examples:
      | action                   |
      | listed                   |
      | settled before a removal |

  Scenario: A served recording that an accepted draft named keeps the draft's sender and note
    Given the word "w1" serves the recording "old" that nothing recorded
    And an accepted draft of "ai@example.org" with the note "second take" put that recording in place
    Then the versions of "w1" should be:
      | version | current | file | uploadedBy     | note        |
      | 1       | true    | old  | ai@example.org | second take |

  Scenario Outline: A letter's recordings that nothing recorded are found from a snapshot of then, once the letter is <moment>
    Given the letter "g1" whose sounds "s1, s2, s3" serve the recordings "one, -, three" that nothing recorded
    And a snapshot of the letter "g1" was taken
    When the letter "g1" is <moment>
    Then the snapshot of the letter should lead to the recordings "s1 one, s3 three"
    And it should say that the recordings of the sounds "" were not kept

    Examples:
      | moment                   |
      | settled before a removal |
      | given a new recording    |

  Scenario: A letter's recordings are listed in the order of its sounds, those of a removed sound last
    Given the letter "g1" whose sounds "s1, s3, s2" serve the recordings "one, three, two" that nothing recorded
    When the letter "g1" is given a new recording
    And the sound "s1" of the letter "g1" is removed
    Then the versions of the letter should be "s3 1, s2 1, s1 2, s1 1"

  Scenario: A snapshot's letter says which sounds' recordings were replaced before versions were kept
    Given the letter "g1" whose sounds "s1, s2, s3" serve the recordings "one, two, three" that nothing recorded
    And a snapshot of the letter "g1" was taken, which kept what its audio is made of
    And the sounds "s2, s3" of the letter "g1" were recorded over before versions were kept
    Then the snapshot of the letter should lead to the recordings "s1 one"
    And it should say that the recordings of the sounds "s2, s3" were not kept

  Scenario: Replacing a recording that nothing recorded keeps it as the version before
    Given the word "w1" serves the recording "old" that nothing recorded
    When "ed@example.org" uploads the recording "new" to the word "w1"
    Then the versions of "w1" should be:
      | version | current | file | uploadedBy     | note |
      | 2       | true    | new  | ed@example.org |      |
      | 1       | false   | old  |                |      |

  Scenario: A write that fails records nothing and leaves no file behind
    Given "ed@example.org" uploads the recording "one" to the word "w1"
    And the registry fails to write
    When "ed@example.org" uploads the recording "two" to the word "w1"
    Then it should fail with "the registry write failed"
    And the word "w1" should serve the recording "one"
    And the versions of "w1" should be:
      | version | current | file | uploadedBy     | note |
      | 1       | true    | one  | ed@example.org |      |
    And the store should hold 1 file

  Scenario: A commit in doubt keeps the file, though no read shows the write yet: the database may still finish it
    Given the connection is lost while the next write is committed
    When "ed@example.org" uploads the recording "one" to the word "w1"
    Then it should fail with "the connection was lost"
    And the store should hold 1 file

  Scenario: A commit in doubt that did land leaves the version and its file
    Given the connection is lost once the next write is committed
    When "ed@example.org" uploads the recording "one" to the word "w1"
    Then it should fail with "the connection was lost"
    And the word "w1" should serve the recording "one"
    And the versions of "w1" should be:
      | version | current | file | uploadedBy     | note |
      | 1       | true    | one  | ed@example.org |      |

  Scenario: A word deleted before the write lands is a 404, and no file is left behind
    Given the word "w1" is deleted
    When "ed@example.org" uploads the recording "one" to the word "w1"
    Then it should be refused with 404
    And the store should hold 0 files

  Scenario: A deleted word's versions are still listed, none current
    Given "ed@example.org" uploads the recording "one" to the word "w1"
    And the word "w1" is deleted
    Then the versions of "w1" should be:
      | version | current | file | uploadedBy     | note |
      | 1       | false   | one  | ed@example.org |      |

  Scenario: Who uploaded a recording is for editors
    Given "ed@example.org" uploads the recording "one" to the word "w1"
    Then the versions of "w1" for a caller who is not an editor should name no uploader

  Scenario: A snapshot's recording that was replaced before versions were kept is a 404, never another one
    Given "ed@example.org" uploads the recording "one" to the word "w1"
    When the recordings of a snapshot of "w1" whose recording was not kept are listed
    Then it should be refused with 404

  Scenario: An asset the library never had, and a version that does not exist, are 404
    When the versions of "nobody" are listed
    Then it should be refused with 404
    When the file of the version "nothing" is read
    Then it should be refused with 404

  Scenario: A file the previous image wrote over is not answered for the version it replaced
    Given the word "w1" serves the recording "old" that nothing recorded
    And the versions of "w1" are listed
    And the previous image writes the recording "over" in the same file of the word "w1"
    Then the file of version 1 of "w1" should be refused with 404
    And the file of version 2 of "w1" should be the recording "over"

  Scenario Outline: The previous image writes A, B and A again in one file: the file is A's, also after the next upload (<checksum>)
    Given the store reports <checksum> checksums
    And the word "w1" serves the recording "A" that nothing recorded
    And the versions of "w1" are listed
    And the previous image writes the recording "B" in the same file of the word "w1"
    And the versions of "w1" are listed
    And the previous image writes the recording "A" in the same file of the word "w1"
    Then the current version of "w1" should be 1 of 2
    And the file of version 1 of "w1" should be the recording "A"
    And the file of version 2 of "w1" should be refused with 404
    When "ed@example.org" uploads the recording "C" to the word "w1"
    Then the current version of "w1" should be 3 of 3
    And the file of version 1 of "w1" should be the recording "A"
    And the file of version 2 of "w1" should be refused with 404
    And the file of version 3 of "w1" should be the recording "C"

    Examples:
      | checksum |
      | sha256   |
      | md5      |

  Scenario: A recording from before fingerprints is answered until the previous image writes over its file
    Given the word "w1" serves the recording "old" from before fingerprints
    Then the file of version 1 of "w1" should be the recording "old"
    When the previous image writes the recording "over" in the same file of the word "w1"
    Then the file of version 1 of "w1" should be refused with 404
    And the file of version 2 of "w1" should be the recording "over"

  Scenario: A recording that nothing recorded, with a checksum, is a 404 while its file holds other bytes
    Given the word "w1" serves the recording "old" that nothing recorded
    And the versions of "w1" are listed
    When the bytes of the file the word "w1" serves are changed in the store
    Then the file of version 1 of "w1" should be refused with 404

  Scenario: An uploaded recording whose file holds other bytes is a 404
    Given "ed@example.org" uploads the recording "one" to the word "w1"
    When the bytes of the file the word "w1" serves are changed in the store
    Then the file of version 1 of "w1" should be refused with 404
