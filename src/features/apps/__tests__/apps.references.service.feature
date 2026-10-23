Feature: References in content documents (spec 017, contract §2.8, §6, research R11, R12)
  A content document's references are found by walking its definition and the document together. Each one is
  checked and projected through the phonics port; the resolved document replaces exactly the references, and every
  reference row carries the fingerprint of its projection (built with an empty base).

  Background:
    Given a definition whose root has the fields:
      """
      [
        { "key": "letter", "node": { "type": "reference", "to": ["grapheme"] } },
        { "key": "title", "node": { "type": "string" } },
        { "key": "a/b~c", "node": { "type": "reference", "to": ["grapheme", "word", "sound"] } },
        { "key": "stones", "node": { "type": "array", "items": { "type": "ref", "definition": "stone" } } },
        { "key": "audios", "node": { "type": "map", "values": { "type": "reference", "to": ["sound"] }, "fields": [ { "key": "intro", "node": { "type": "string" } } ] } },
        { "key": "free", "node": { "type": "union", "options": [ { "type": "string" }, { "type": "number" } ] } }
      ]
      """
    And the named definitions:
      """
      { "stone": { "type": "object", "fields": [ { "key": "StoneText", "node": { "type": "reference", "to": ["grapheme", "word"] } }, { "key": "label", "node": { "type": "string" } } ] } }
      """
    And the phonics port knows in "en":
      | type     | id | text |
      | grapheme | g1 | a    |
      | grapheme | g2 | b    |
      | word     | w1 | cat  |
      | sound    | s1 | /k/  |
    And the phonics port knows in "fr":
      | type     | id | text |
      | grapheme | f1 | é    |

  Scenario: References are collected through arrays, maps and named definitions, with escaped JSON Pointers
    Given the document:
      """
      {
        "title": "x", "letter": { "type": "grapheme", "id": "g1" }, "a/b~c": { "type": "sound", "id": "s1" },
        "stones": [ { "StoneText": { "type": "word", "id": "w1" }, "label": "first" }, { "StoneText": { "type": "grapheme", "id": "g2" } } ],
        "audios": { "intro": "plain text", "Select your player": { "type": "sound", "id": "s1" } },
        "free": "not a reference"
      }
      """
    When I collect its references
    Then the references should be:
      | path                       | type     | id |
      | /letter                    | grapheme | g1 |
      | /a~1b~0c                   | sound    | s1 |
      | /stones/0/StoneText        | word     | w1 |
      | /stones/1/StoneText        | grapheme | g2 |
      | /audios/Select your player | sound    | s1 |

  Scenario: The resolved document replaces exactly the references, keeping every other value and the key order
    Given the document:
      """
      { "title": "x", "letter": { "type": "grapheme", "id": "g1" }, "stones": [ { "label": "first", "StoneText": { "type": "word", "id": "w1" } } ], "free": 3 }
      """
    When I resolve it in "en" with the base "https://api.example.org"
    Then the resolution should be ok with 2 reference rows
    And the resolved document should be exactly:
      """
      {"title":"x","letter":{"type":"grapheme","id":"g1","text":"a","audioUrl":"https://api.example.org/api/public/g1/audio"},"stones":[{"label":"first","StoneText":{"type":"word","id":"w1","text":"cat","audioUrl":"https://api.example.org/api/public/w1/audio"}}],"free":3}
      """
    And the authoring document should be unchanged

  Scenario: A document without references has no resolved document and no reference rows
    Given the document:
      """
      { "title": "x", "stones": [ { "label": "no reference here" } ] }
      """
    When I resolve it in "en" with the base "https://api.example.org"
    Then the resolution should be ok with 0 reference rows
    And the resolved document should be null

  Scenario: Fingerprints ignore the URL base and the key order of a projection
    Given the document:
      """
      { "letter": { "type": "grapheme", "id": "g1" } }
      """
    When I resolve it in "en" with the base "https://api.example.org"
    And I resolve it again in "en" with the base "https://other.example.org" and the projection keys reversed
    Then both resolutions should have the same fingerprints
    And the fingerprint should be the SHA-256 of the canonical projection with origin-relative URLs

  Scenario: Unknown references and references of another language are problems at their paths
    Given the document:
      """
      { "letter": { "type": "grapheme", "id": "f1" }, "stones": [ { "StoneText": { "type": "word", "id": "nope" } } ], "a/b~c": { "type": "sound", "id": "g1" } }
      """
    When I resolve it in "en" with the base "https://api.example.org"
    Then the resolution should have the issues:
      | path                | code                     |
      | /letter             | REFERENCE_WRONG_LANGUAGE |
      | /a~1b~0c            | REFERENCE_NOT_FOUND      |
      | /stones/0/StoneText | REFERENCE_NOT_FOUND      |

  Scenario: Any value at a reference node counts as holding references; values elsewhere do not
    Given the document:
      """
      { "title": "x", "free": "g1" }
      """
    Then the document should hold no references
    Given the document:
      """
      { "stones": [ { "StoneText": "a" } ] }
      """
    Then the document should hold references
