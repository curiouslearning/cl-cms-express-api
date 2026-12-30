Feature: The recording worklist of a language (Git Issue #41, F5)
  What still needs a recording, worked out at each read from the library's items missing audio and the checks of the
  games switched on in the language. The library and the checks are fakes here; the API scenarios read the real ones.

  Background:
    Given the items to record of English:
      | id | type     | text  | sounds            | draft |
      | w2 | word     | pear  |                   |       |
      | w1 | word     | Apple |                   | yes   |
      | s1 | sentence | I eat |                   |       |
      | y1 | syllable | ka    |                   |       |
      | g1 | grapheme | b     | so1:b             |       |
      | g2 | grapheme | a     | so2:a so3:e:draft |       |
    And the games of English:
      | app      | state   | visible |
      | ftm      | on      | yes     |
      | crwp:cat | on      | no      |
      | old      | off     | no      |
      | gone     | removed | no      |

  Scenario: Letters, syllables, words, sentences, each by text; a letter names its unrecorded sounds
    When the worklist is read
    Then the items should be "g2, g1, y1, w1, w2, s1"
    And the item "g2" should have the sounds "so2 a, so3 e (draft waiting)"
    And the item "w1" should have no sounds and a recording waiting for review
    And the item "w2" should have no sounds and no recording waiting for review

  Scenario: The items a game needs come first and say which games need them
    Given "ftm" needs the recordings of "w2, s1"
    And "crwp:cat" needs the recordings of "w2"
    When the worklist is read
    Then the items should be "w2, s1, g2, g1, y1, w1"
    And the item "w2" should be needed by "ftm::en, crwp:cat::en"
    And the item "s1" should be needed by "ftm::en"
    And the item "g2" should be needed by ""

  Scenario: An item that fails two rules of one game is that game's once
    Given "ftm" needs the recordings of "w2, s1"
    And "ftm" needs the recordings of "w2"
    When the worklist is read
    Then the item "w2" should be needed by "ftm::en"
    And the games should be:
      | app          | status   | message | short | toRecord | notInLibrary |
      | ftm::en      | blocking |         | 3     | 2        | 0            |
      | crwp:cat::en | complete |         | 0     | 0        | 0            |

  Scenario: Items of the same type and text are ordered by id, so a page never repeats one
    Given the items to record of English:
      | id | type | text | sounds | draft |
      | w9 | word | bank |        |       |
      | w3 | word | bank |        |       |
      | w5 | word | bank |        |       |
    When the worklist is read
    Then the items should be "w3, w5, w9"

  Scenario: A game that needs a phoneme recorded needs the letters whose unrecorded sounds use it
    Given "ftm" needs the recordings of the phoneme "e"
    When the worklist is read
    Then the item "g2" should be needed by "ftm::en"
    And the item "g1" should be needed by ""

  Scenario: A game whose rule is already met needs none of the items that still fail it
    Given "ftm" has enough recorded items without "w2"
    And "crwp:cat" needs the recordings of "s1"
    When the worklist is read
    Then the items should be "s1, g2, g1, y1, w1, w2"
    And the item "w2" should be needed by ""
    And the games should be:
      | app          | status   | message | short | toRecord | notInLibrary |
      | ftm::en      | blocking |         | 0     | 0        | 0            |
      | crwp:cat::en | blocking |         | 1     | 1        | 0            |

  Scenario: An item that fails a game's check for another reason than its recording is not needed by it
    Given "w1" is too long for "ftm"
    When the worklist is read
    Then the item "w1" should be needed by ""

  Scenario: An item that a recording alone cannot make pass is not needed; one that can still be split into stones is
    Given "w1" has no recording and is too long for "ftm"
    And "w2" has no recording and is not split into stones for "ftm"
    When the worklist is read
    Then the item "w1" should be needed by ""
    And the item "w2" should be needed by "ftm::en"

  Scenario: A text that is too long only by a warning does not stop a recording from helping
    Given "w1" has no recording and is a little too long for "ftm"
    When the worklist is read
    Then the item "w1" should be needed by "ftm::en"

  Scenario: A recording that a rule only warns about is not needed, as the item passes without it
    Given "w1" has no recording, which "ftm" only warns about
    When the worklist is read
    Then the item "w1" should be needed by ""
    And the items should be "g2, g1, y1, w1, w2, s1"

  Scenario: The games are those switched on, publishable or not, with what each still needs
    Given "ftm" needs the recordings of "w2, s1"
    And "ftm" asks for 10 words and the library has 3
    And the check of "crwp:cat" cannot run because "Unknown game"
    When the worklist is read
    Then the games should be:
      | app          | status       | message      | short | toRecord | notInLibrary |
      | ftm::en      | blocking     |              | 12    | 2        | 7            |
      | crwp:cat::en | check-failed | Unknown game | 0     | 0        | 0            |

  Scenario Outline: The list is narrowed and paged; the counts stay those of the whole list
    Given "ftm" needs the recordings of "w2, s1"
    And "crwp:cat" needs the recordings of "w2"
    When the worklist is read with <query>
    Then the items should be "<items>"
    And the total should be <total>
    And the counts should be 2 letters, 1 syllable, 2 words and 1 sentence

    Examples:
      | query                                       | items  | total |
      | {"type":"word"}                             | w2, w1 | 2     |
      | {"neededBy":"any"}                          | w2, s1 | 2     |
      | {"neededBy":"crwp:cat::en"}                 | w2     | 1     |
      | {"neededBy":"any","type":"sentence"}        | s1     | 1     |
      | {"limit":2,"offset":1}                      | s1, g2 | 6     |

  Scenario: What a game asks for beyond the library is a line to create, with the rule's words
    Given the games ask for, with so many in the library:
      | app      | type     | needed | matching | counts    | longest text  |
      | ftm      | word     | 10     | 3        | tag "ftm" | 8 (a warning) |
      | ftm      | sentence | 2      | 2        |           |               |
      | crwp:cat | grapheme | 4      | 0        | used none |               |
    When the worklist is read
    Then what is to be created should be:
      | type     | upTo | tag | longest text | needed by    |
      | grapheme | 4    |     |              | crwp:cat::en |
      | word     | 7    | ftm | 8            | ftm::en      |
    And the total should be 6

  Scenario: The same need of several games, or of two rules of one, is one line with the largest number; another longest text or tag is another line
    Given the games ask for, with so many in the library:
      | app      | type | needed | matching | counts    | longest text |
      | ftm      | word | 5      | 0        | tag "ftm" |              |
      | ftm      | word | 7      | 0        | tag "ftm" |              |
      | crwp:cat | word | 9      | 0        | tag "ftm" |              |
      | ftm      | word | 4      | 0        | tag "ftm" | 8            |
      | crwp:cat | word | 3      | 1        | tag "cat" |              |
      | crwp:cat | word | 6      | 1        |           |              |
    When the worklist is read
    Then what is to be created should be:
      | type | upTo | tag | longest text | needed by             |
      | word | 5    |     |              | crwp:cat::en          |
      | word | 2    | cat |              | crwp:cat::en          |
      | word | 4    | ftm | 8            | ftm::en               |
      | word | 9    | ftm |              | ftm::en, crwp:cat::en |

  Scenario: An item whose text is too long for a rule does not count for it, so its replacement is to be created; where every item must pass, it has to be shortened instead
    Given the games ask for, with so many in the library:
      | app | type | needed | matching | counts  | longest text  | too long | every item must pass |
      | ftm | word | 10     | 7        | tag "a" | 8             | 3        |                      |
      | ftm | word | 10     | 10       | tag "b" | 8             | 3        |                      |
      | ftm | word | 10     | 10       | tag "c" | 8 (a warning) | 3        |                      |
      | ftm | word | 10     | 7        | tag "d" | 8             | 3        | yes                  |
      | ftm | word | 10     | 10       | tag "e" | 8             | 3        | yes                  |
    When the worklist is read
    Then what is to be created should be:
      | type | upTo | tag | longest text | needed by |
      | word | 6    | a   | 8            | ftm::en   |
      | word | 3    | b   | 8            | ftm::en   |
      | word | 3    | d   | 8            | ftm::en   |

  Scenario: No line where creating an item cannot help: a rule that counts what an app uses, or phonemes; the game still counts them
    Given the games ask for, with so many in the library:
      | app | type    | needed | matching | counts   | longest text |
      | ftm | word    | 5      | 0        | used any |              |
      | ftm | word    | 3      | 0        | used app |              |
      | ftm | phoneme | 2      | 0        |          |              |
    When the worklist is read
    Then what is to be created should be:
      | type | upTo | tag | longest text | needed by |
    And the games should be:
      | app          | status   | message | short | toRecord | notInLibrary |
      | ftm::en      | blocking |         | 10    | 0        | 10           |
      | crwp:cat::en | complete |         | 0     | 0        | 0            |

  Scenario Outline: What is to be created follows the filters, not the page
    Given the games ask for, with so many in the library:
      | app      | type     | needed | matching | counts | longest text |
      | ftm      | word     | 5      | 0        |        |              |
      | crwp:cat | sentence | 3      | 0        |        |              |
    When the worklist is read with <query>
    Then the kinds to be created should be "<types>"

    Examples:
      | query                                          | types          |
      | {"limit":1,"offset":3}                         | word, sentence |
      | {"type":"word"}                                | word           |
      | {"neededBy":"any"}                             | word, sentence |
      | {"neededBy":"crwp:cat::en"}                    | sentence       |
      | {"neededBy":"crwp:cat::en","type":"word"}      |                |

  Scenario: The library is opened once, and the checks read it
    When the worklist is read
    Then the library should have been opened once and handed to the checks

  Scenario: A language with nothing to record and no game switched on
    Given English has nothing to record and no game
    When the worklist is read
    Then the items should be ""
    And the total should be 0

  Scenario: A game that is not switched on in the language is refused as a filter
    When the worklist is read with {"neededBy":"old::en"}
    Then it should fail with "VALIDATION_ERROR" mentioning "old::en"

  Scenario: An unknown language is not found
    When the worklist of "xx" is read
    Then it should fail with "NOT_FOUND" mentioning "xx"
