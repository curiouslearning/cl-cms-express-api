Feature: Template sentences port (spec 020)
  The sentences port of the seed-from-template workflow is the ordinary sentence create, with no audio; its registry row is written with it.

  Scenario: A sentence is created with its gloss, no audio and a live registry row
    When the port creates the sentence "I see a cat." in "xx" with the gloss "I see a cat."
    Then the port should have created it
    And "xx" should hold 1 live sentence with no audio and the gloss "I see a cat."

  Scenario: A text that already exists is skipped, not an error
    Given the sentence "A dog runs." exists in "xx"
    When the port creates the sentence "A dog runs." in "xx" with the gloss "A dog runs."
    Then the port should have skipped it
    And "xx" should hold 1 live sentence with no audio and the gloss "mine"

  Scenario: Only live sentences are listed: a deleted one is not a template
    Given the sentence "A dog runs." exists in "xx"
    And the sentence "Gone soon." exists in "xx"
    When the sentence "Gone soon." in "xx" is deleted
    Then the port should list "A dog runs." for "xx" and nothing for "yy"

  Scenario: Listing gives the texts
    Given the sentence "A dog runs." exists in "xx"
    Then the port should list "A dog runs." for "xx" and nothing for "yy"
