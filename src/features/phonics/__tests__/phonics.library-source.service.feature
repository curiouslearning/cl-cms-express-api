Feature: One phonics asset as a library asset (Git Issue #40)
  The library reads one letter, phoneme or word for its detail and for the marker of its content. What it reads is what the
  language's list says of it, without reading the language.

  Background:
    Given the seeded letters of "en", and the words "ab" of two sounds and "xy" of none

  Scenario: One asset read alone is as its language's list has it
    Then every asset of "en", read alone, should equal its item in the list

  Scenario Outline: One asset is read without the lists of its language
    When I read the <type> "<text>" alone
    Then the lists read should be "<lists>"

    Examples:
      | type     | text | lists         |
      | grapheme | a    |               |
      | word     | ab   |               |
      | phoneme  | a    | listGraphemes |

  Scenario: An id that is none of the three is not found
    Then the asset "nope" should not be found
