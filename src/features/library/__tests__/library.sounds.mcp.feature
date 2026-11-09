Feature: Grapheme sound tools (spec 021, T020)
  A sound is one grapheme making one phoneme; it holds the audio. A grapheme can have several, in `sortOrder`.
  Seed: English graphemes a-z (10000000-...NN) each with one sound (30000000-...NN) on the phoneme of the same letter;
  "s" is 19, "c" is 03, "h" is 08.

  Background:
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"ʃ"}
    And I remember the result field "id" as "esh"
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"ʒ"}
    And I remember the result field "id" as "ezh"

  @tool:library_add_grapheme_sound
  Scenario: A sound is added by phoneme label or by phoneme id, after the existing ones
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"ʃ"}
    Then the result "phoneme.label" equals "ʃ"
    And the result "graphemeId" equals "10000000-0000-4000-8000-000000000019"
    And the result "sortOrder" equals 1
    And the result "hasAudio" equals false
    When I call the tool "library_add_grapheme_sound" with {"id":"10000000-0000-4000-8000-000000000019","phoneme":"{{ezh}}"}
    Then the result "phoneme.label" equals "ʒ"
    And the result "sortOrder" equals 2
    When I call the tool "library_get_asset" with {"key":"en.grapheme.s"}
    Then the result "detail.sounds" has 3 items

  @tool:library_add_grapheme_sound
  Scenario: A duplicate pair is CONFLICT, an unknown phoneme or a wrong asset is an error
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"ʃ"}
    And I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"ʃ"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"nope"}
    Then the result is an error "VALIDATION"
    And the error message should include "phoneme"
    And the error message should include "nope"
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_add_grapheme_sound" with {"key":"en.phoneme.s","phoneme":"ʃ"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "Grapheme"
    And the error message should include "en.phoneme.s"
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.nothing","phoneme":"ʃ"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_add_grapheme_sound" with {"phoneme":"ʃ"}
    Then the result is an error "VALIDATION"

  @tool:library_update_grapheme_sound
  Scenario: A sound's phoneme and order change
    Given I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"ʃ"}
    And I remember the result field "id" as "snd"
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.s","soundId":"{{snd}}","sortOrder":5}
    Then the result "sortOrder" equals 5
    And the result "phoneme.label" equals "ʃ"
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.s","soundId":"{{snd}}","phoneme":"ʒ"}
    Then the result "phoneme.label" equals "ʒ"
    And the result "sortOrder" equals 5
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.s","soundId":"{{snd}}","phoneme":"{{esh}}","sortOrder":0}
    Then the result "phoneme.label" equals "ʃ"
    And the result "sortOrder" equals 0

  @tool:library_update_grapheme_sound
  Scenario: A phoneme the grapheme already has is CONFLICT, and other mistakes are errors
    Given I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"ʃ"}
    And I remember the result field "id" as "snd"
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.s","soundId":"{{snd}}","phoneme":"s"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.s","soundId":"{{snd}}","phoneme":"nope"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.c","soundId":"{{snd}}","sortOrder":1}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.s","soundId":"not-a-uuid","sortOrder":1}
    Then the result is an error "VALIDATION"
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.s","soundId":"{{snd}}","sortOrder":-1}
    Then the result is an error "VALIDATION"

  @tool:library_remove_grapheme_sound
  Scenario: A sound is removed
    Given I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"ʃ"}
    And I remember the result field "id" as "snd"
    When I call the tool "library_remove_grapheme_sound" with {"key":"en.grapheme.s","soundId":"{{snd}}"}
    Then the result "removed" equals true
    When I call the tool "library_get_asset" with {"key":"en.grapheme.s"}
    Then the result "detail.sounds" has 1 items
    When I call the tool "library_remove_grapheme_sound" with {"key":"en.grapheme.s","soundId":"{{snd}}"}
    Then the result is an error "NOT_FOUND"

  @tool:library_remove_grapheme_sound
  Scenario: A sound that a word segment uses cannot be removed, as on REST
    Given I call the tool "library_create_asset" with {"type":"word","language":"en","text":"c","segments":["c"]}
    When I call the tool "library_remove_grapheme_sound" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000003"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.c"}
    Then the result "detail.sounds" has 1 items

  @tool:library_remove_grapheme_sound
  Scenario: A sound that an app content uses is REFERENCED, with the usages
    Given an admin sends POST "/api/apps" with {"name":"Reference Game","url":"https://refs.example.org/","definition":{"format":"cms-definition/1","schemaVersion":"1.0.0","root":{"type":"object","fields":[{"key":"sound","node":{"type":"reference","to":["sound"]}}]}}}
    And I remember the REST response field "id" as "game"
    And an admin sends POST "/api/apps/{{game}}/contents" with {"name":"Level 1","langCode":"en","data":{"sound":{"type":"sound","id":"30000000-0000-4000-8000-000000000008"}}}
    When I call the tool "library_remove_grapheme_sound" with {"key":"en.grapheme.h","soundId":"30000000-0000-4000-8000-000000000008"}
    Then the result is an error "REFERENCED"
    And the error details should include "Level 1"

  Scenario: The sound tools are write tools, hidden from an upload token, and removing is destructive
    When I list the tools
    Then the listed tools should include "library_add_grapheme_sound,library_update_grapheme_sound,library_remove_grapheme_sound"
    And the listed tool "library_remove_grapheme_sound" should be annotated destructive
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "library_add_grapheme_sound"
    When I call the tool "library_remove_grapheme_sound" with {"key":"en.grapheme.s","soundId":"30000000-0000-4000-8000-000000000019"}
    Then the result is an error "FORBIDDEN"

  @tool:library_add_grapheme_sound
  Scenario Outline: A phoneme given decomposed or padded is matched by its normalised label
    Given I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"<label>"}
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"<sent>"}
    Then the result "phoneme.label" equals "<label>"

    Examples:
      | label | sent                |
      | é     | e\u0301             |
      | ɑ̃     | \u0251\u0303        |
      | t͡ʃ    | t\u0361\u0283      |

  @tool:library_add_grapheme_sound
  Scenario: A phoneme of another language is refused
    Given I call the tool "library_create_asset" with {"type":"phoneme","language":"sw","label":"kk"}
    And I remember the result field "id" as "swphoneme"
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"kk"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"{{swphoneme}}"}
    Then the result is an error "VALIDATION"

  @tool:library_add_grapheme_sound
  Scenario: A sound is described the same way by the read and the write tools
    When I call the tool "library_add_grapheme_sound" with {"key":"en.grapheme.s","phoneme":"ʃ"}
    Then the result "graphemeText" equals "s"
    And the result "audioUrl" equals null
    And the result "hasAudio" equals false
    When I call the tool "library_get_asset" with {"key":"en.grapheme.s"}
    Then the result "detail.sounds.1.graphemeText" equals "s"
    And the result "detail.sounds.1.audioUrl" equals null

