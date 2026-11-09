Feature: Word segment reference forms are extensible and stored as sounds (spec 021, T019, assumption A1)
  A new reference form is one resolver entry: no new tool, no new schema, and the stored segments stay sound ids.
  Fakes only.

  Scenario: A made-up form is refused until it is registered, then words accept it
    Given the library tools over a fake phonics service that knows the grapheme "b" with one sound
    When an edit token creates the word "bab" with the segments ["initial:b"]
    Then the call should fail with "VALIDATION"
    And the error message should include "segments.0"
    Given the same tools with the made-up reference form "initial:<grapheme>" registered for word segments
    When an edit token creates the word "bab" with the segments ["initial:b"]
    Then the call should succeed
    And the phonics service should have been given the sound id of "b" as the only segment

  Scenario: Registering a form changes no tool and no schema
    Given the library tools over a fake phonics service that knows the grapheme "b" with one sound
    And the same tools with the made-up reference form "initial:<grapheme>" registered for word segments
    Then both tool lists should have the same tool names
    And both "library_create_asset" input schemas should be identical

  Scenario: The segments of a batch are looked up once
    Given the same tools with the made-up reference form "initial:<grapheme>" registered for word segments
    When an edit token creates the word "bab" with 80 segments of mixed forms
    Then the call should succeed
    And the phonics service should have listed the graphemes once

  Scenario: Segments are stored as sound ids whatever form they came in
    Given the library tools over a fake phonics service that knows the grapheme "b" with one sound
    When an edit token creates the word "bab" with the segments ["b",{"grapheme":"b","phoneme":"b"}]
    Then the call should succeed
    And the phonics service should have been given the sound id of "b" for every segment
