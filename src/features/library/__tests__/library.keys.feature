Feature: Library asset keys (spec 019)
  The slug of an asset's text and the key candidates `<language>.<type>.<slug>`, `-2`, `-3`.

  Scenario Outline: The slug of a text
    Then the slug of "<text>" should be "<slug>"

    Examples:
      | text         | slug     |
      | Kitabu       | kitabu   |
      |   a  b   c   | a-b-c    |
      | Ñandú        | ñandú    |
      | /k/          | k        |
      | A            | a        |
      | ngoma!!      | ngoma    |
      | - x -        | x        |

  Scenario Outline: Text with no letters or digits gets a short hash
    Then the slug of "<text>" should be "<slug>"

    Examples:
      | text | slug      |
      | ...  | hab5df625 |
      | ?    | h8a8de823 |

  Scenario: A long text is cut at 60 code points
    Then the slug of 80 repeated "é" should be 60 characters long
    And the slug of 80 repeated "𠀀" should be 60 code points long

  Scenario: Keys are language, type and slug; collisions take -2, -3
    Then the base key of "sw" "word" "Kitabu" should be "sw.word.kitabu"
    And the candidate keys of "sw.word.a" should be "sw.word.a, sw.word.a-2, sw.word.a-3"
