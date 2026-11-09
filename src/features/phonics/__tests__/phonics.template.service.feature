Feature: Template words port (spec 020)
  The words port of the seed-from-template workflow is the ordinary word create, with no segments and no audio.

  Scenario: A word is created with its gloss and tags and no segments or audio
    When the port creates the word "cat" in "en" with the gloss "cat" and the tags "animal, template"
    Then the port should have created it
    And the words of "en" should be "cat[animal,template]" with no segments and no audio and the gloss "cat"

  Scenario: A text that already exists is skipped, not an error
    Given the word "cat" exists in "en"
    When the port creates the word "cat" in "en" with the gloss "cat" and the tags "template"
    Then the port should have skipped it
    And the words of "en" should be "cat[]" with no segments and no audio and the gloss "mine"

  Scenario: Listing gives text and tags
    Given the word "dog" exists in "en"
    Then the port should list "dog[]" for "en" and nothing for "fr"
