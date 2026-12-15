Feature: Seeding a language from a template language (spec 020 workflow)
  An explicit, ordered workflow: assertTargetInSetup, copyWords, copySentences. Fake ports record every call.

  Background:
    Given the language "en" is active with the words "cat" tagged "animal", "dog" tagged "" and the sentences "I see a cat.", "A dog runs."
    And the language "xx" is draft with nothing
    And the language "yy" is active with nothing

  Scenario: The steps run in order and copy words and sentences
    When I seed "xx" from "en"
    Then the result should be 2 words and 2 sentences
    And the steps should have run in the order "assertTargetInSetup, copyWords, assertTargetInSetup, copySentences"
    And the words of "xx" should be "cat[animal,template], dog[template]"
    And the word "cat" of "xx" should have the gloss "cat"
    And the sentences of "xx" should be "I see a cat., A dog runs." with the gloss equal to the text

  Scenario: A second run creates nothing
    When I seed "xx" from "en"
    And I seed "xx" from "en"
    Then the result should be 0 words and 0 sentences

  Scenario: Texts the target already has are skipped
    Given the language "xx" already has the word "cat" and the sentence "A dog runs."
    When I seed "xx" from "en"
    Then the result should be 1 words and 1 sentences

  Scenario: Only a draft language is seeded
    When I try to seed "yy" from "en"
    Then a "ConflictError" should be raised with 'Language "yy" is not in setup'
    And no copy step should have run

  Scenario: An unknown target is not found
    When I try to seed "zz" from "en"
    Then a "NotFoundError" should be raised with 'Language "zz" not found'

  Scenario Outline: Nothing is copied from itself or from a language that does not exist
    When I seed "<target>" from "<template>"
    Then the result should be 0 words and 0 sentences
    And no copy step should have run

    Examples:
      | target | template |
      | xx     | xx       |
      | xx     | missing  |

  Scenario: A status change between the steps stops the run with the same 409
    Given the target "xx" is retired by someone else once the words are copied
    When I try to seed "xx" from "en"
    Then a "ConflictError" should be raised with 'Language "xx" is not in setup'
    And the steps should have run in the order "assertTargetInSetup, copyWords, assertTargetInSetup"
    And "xx" should hold no sentences

  Scenario: A duplicate is skipped, every other failure stops the run
    Given creating the word "dog" fails with an unrelated conflict
    When I try to seed "xx" from "en"
    Then a "ConflictError" should be raised with 'Word "dog" is locked by something else'

  Scenario: The template tag is not duplicated and respects the 20-tag limit
    Given the language "en" also has the word "full" with 20 tags and the word "again" tagged "template"
    When I seed "xx" from "en"
    Then the tags of the word "full" of "xx" should be 20 and not include "template"
    And the tags of the word "again" of "xx" should be "template"
