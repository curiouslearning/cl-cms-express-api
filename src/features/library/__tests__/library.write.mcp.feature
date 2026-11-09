Feature: Library create, update and delete tools for phonemes, syllables and sentences (spec 021, T018)
  One generic tool each, dispatching on `type` to an adapter. Graphemes and words follow in T019.
  Seed: English graphemes a-z with phonemes (20000000-...NN, label = the letter) and one sound each.

  @tool:library_create_asset
  Scenario Outline: Creating a phoneme, a syllable or a sentence returns the asset with its stable key
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with <input>
    Then the result is not an error
    And the result "type" equals "<type>"
    And the result "key" equals "<key>"
    And the result "languageCode" equals "en"
    And the result "id" is a string
    When I call the tool "library_get_asset" with {"key":"<key>"}
    Then the result "type" equals "<type>"

    Examples:
      | input                                                                           | type     | key                     |
      | {"type":"phoneme","language":"en","label":"sh","ipa":"ʃ"}                       | phoneme  | en.phoneme.sh           |
      | {"type":"syllable","language":"en","text":"ba"}                                 | syllable | en.syllable.ba          |
      | {"type":"sentence","language":"en","text":"The cat sat.","gloss":"a cat sat"} | sentence | en.sentence.the-cat-sat |

  @tool:library_create_asset
  Scenario: A duplicate label or text is CONFLICT, an unknown language or a bad input is VALIDATION
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"c"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_create_asset" with {"type":"sentence","language":"en","text":"Hello"}
    And I call the tool "library_create_asset" with {"type":"sentence","language":"en","text":"Hello"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"zz","text":"ba"}
    Then the result is an error "VALIDATION"
    And the error message should include "zz"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"en"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_create_asset" with {"type":"wombat","language":"en","text":"x"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba","extra":1}
    Then the result is an error "VALIDATION"

  @tool:library_update_asset
  Scenario: Updating text keeps the id and the key, by id or by key
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    And I remember the result field "id" as "ba"
    When I call the tool "library_update_asset" with {"id":"{{ba}}","text":"be"}
    Then the result "text" equals "be"
    And the result "id" equals "{{ba}}"
    And the result "key" equals "en.syllable.ba"
    When I call the tool "library_update_asset" with {"key":"en.syllable.ba","text":"bi"}
    Then the result "text" equals "bi"
    And the result "key" equals "en.syllable.ba"
    When I call the tool "library_get_asset" with {"id":"{{ba}}"}
    Then the result "text" equals "bi"

  @tool:library_update_asset
  Scenario: Phoneme and sentence fields update, and a field of another type is VALIDATION
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"phoneme","language":"en","label":"sh"}
    And I remember the result field "id" as "sh"
    And I call the tool "library_create_asset" with {"type":"sentence","language":"en","text":"Hello"}
    And I remember the result field "id" as "hello"
    When I call the tool "library_update_asset" with {"id":"{{sh}}","ipa":"ʃ"}
    Then the result "ipa" equals "ʃ"
    When I call the tool "library_update_asset" with {"id":"{{hello}}","gloss":"a greeting"}
    Then the result "gloss" equals "a greeting"
    When I call the tool "library_update_asset" with {"id":"{{hello}}","ipa":"x"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_update_asset" with {"id":"{{sh}}","text":"x"}
    Then the result is an error "VALIDATION"

  @tool:library_update_asset
  Scenario: Passing language, neither id nor key, a duplicate text or an unknown asset is an error
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    And I remember the result field "id" as "ba"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"be"}
    When I call the tool "library_update_asset" with {"id":"{{ba}}","language":"sw"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_update_asset" with {"text":"x"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_update_asset" with {"id":"{{ba}}","text":"be"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_update_asset" with {"key":"en.syllable.nothing","text":"x"}
    Then the result is an error "NOT_FOUND"

  @tool:library_delete_asset
  Scenario: Deleting by id or by key removes the asset, and its key stays reserved
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    And I remember the result field "id" as "ba"
    And I call the tool "library_create_asset" with {"type":"sentence","language":"en","text":"Hello"}
    When I call the tool "library_delete_asset" with {"id":"{{ba}}"}
    Then the result "deleted" equals true
    And the result "id" equals "{{ba}}"
    And the result "key" equals "en.syllable.ba"
    When I call the tool "library_get_asset" with {"id":"{{ba}}"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_delete_asset" with {"key":"en.sentence.hello"}
    Then the result "deleted" equals true
    When I call the tool "library_delete_asset" with {"key":"en.sentence.hello"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    Then the result "key" equals "en.syllable.ba-2"

  @tool:library_delete_asset
  Scenario: A phoneme that a sound uses cannot be deleted, as on REST
    Given an "edit" token owned by a "user"
    When I call the tool "library_delete_asset" with {"key":"en.phoneme.c"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_get_asset" with {"key":"en.phoneme.c"}
    Then the result is not an error

  Scenario: The delete tool is marked destructive and the write tools are not read-only
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tools should include "library_create_asset,library_update_asset,library_delete_asset"
    And the listed tool "library_delete_asset" should be annotated destructive
    And the listed tool "library_create_asset" should not be annotated read-only

  Scenario: An upload token cannot see or call the write tools
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "library_create_asset"
    And the listed tools should not include "library_update_asset"
    And the listed tools should not include "library_delete_asset"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    Then the result is an error "FORBIDDEN"
    When I call the tool "library_delete_asset" with {"key":"en.phoneme.c"}
    Then the result is an error "FORBIDDEN"

  Scenario: An edit token of a contributor is refused too
    Given an "edit" token owned by a "contributor"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    Then the result is an error "FORBIDDEN"

  Scenario: Every write call logs one line with the affected asset id and no input
    Given an "edit" token owned by a "user"
    When I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"secret-text"}
    And I remember the result field "id" as "ba"
    And I call the tool "library_update_asset" with {"id":"{{ba}}","text":"other-secret"}
    And I call the tool "library_delete_asset" with {"id":"{{ba}}"}
    Then the app should have logged 3 "mcp tool write" lines touching "{{ba}}"
    And no log line should contain "secret-text"
