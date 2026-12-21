Feature: Phonics API (contract v1: graphemes, phonemes, sounds and words)
  Signed-in users read a language's phonics inventory; editors change it. The base seed holds English a–z: grapheme
  of the n-th letter 10000000-0000-4000-8000-0000000000NN, its phoneme 20000000-…NN and its sound 30000000-…NN
  (NN = 01…26). "a" = 01, "b" = 02, "c" = 03, "t" = 20.

  # ── Phonemes ───────────────────────────────────────────────────────────────────────────────────────────────────

  Scenario: Listing a language's phonemes, sorted by label
    Given I am signed in as a contributor
    When I GET "/api/phonemes?language=en"
    Then the response status should be 200
    And the response should be a list of 26 items
    And the response field "0" should equal { "id": "20000000-0000-4000-8000-000000000001", "languageCode": "en", "label": "a", "ipa": null }
    And the response field "25.label" should equal "z"

  Scenario: Listing phonemes of a language without any is an empty list
    Given I am signed in as a contributor
    When I GET "/api/phonemes?language=fr"
    Then the response status should be 200
    And the response should be a list of 0 items

  Scenario: The language query is required
    Given I am signed in as a contributor
    When I GET "/api/phonemes"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Creating a phoneme
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "  /k/ ", "ipa": "k" }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/phonemes/[0-9a-f-]{36}$"
    And the response should match:
      """
      { "languageCode": "en", "label": "/k/", "ipa": "k" }
      """
    When I GET "/api/phonemes?language=en"
    Then the response list should contain an item matching:
      """
      { "label": "/k/", "ipa": "k" }
      """

  Scenario: An empty IPA is stored as null, and a label is case-sensitive
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "A", "ipa": " " }
      """
    Then the response status should be 201
    And the response field "ipa" should equal null

  Scenario: A phoneme label is unique in its language
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "a" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario: A phoneme for an unknown language is a validation error
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "xx", "label": "a" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["languageCode"]

  Scenario Outline: Rejecting invalid phoneme details
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | body                                                  |
      | { "languageCode": "en", "label": "  " }               |
      | { "languageCode": "en" }                              |
      | { "label": "x" }                                      |
      | { "languageCode": "en", "label": "x", "extra": true } |

  Scenario: Updating a phoneme answers the phoneme
    Given I am signed in as an editor
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "label": "/a/", "ipa": "æ" }
      """
    Then the response status should be 200
    And the response should be exactly:
      """
      { "id": "20000000-0000-4000-8000-000000000001", "languageCode": "en", "label": "/a/", "ipa": "æ" }
      """
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "ipa": null }
      """
    Then the response field "ipa" should equal null
    And the response field "label" should equal "/a/"

  Scenario: Renaming a phoneme to a taken label is a conflict
    Given I am signed in as an editor
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "label": "b" }
      """
    Then the response status should be 409

  Scenario: The language of a phoneme cannot be changed
    Given I am signed in as an editor
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "languageCode": "fr" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Updating or deleting an unknown phoneme
    Given I am signed in as an editor
    When I PATCH "/api/phonemes/99999999-0000-4000-8000-000000000001" with:
      """
      { "label": "q" }
      """
    Then the response status should be 404
    When I DELETE "/api/phonemes/99999999-0000-4000-8000-000000000001"
    Then the response status should be 404

  Scenario: A malformed phoneme id is a validation error
    Given I am signed in as an editor
    When I DELETE "/api/phonemes/not-a-uuid"
    Then the response status should be 400

  Scenario: Deleting an unused phoneme
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "/ʃ/" }
      """
    And I remember the response field "id" as "phoneme"
    And I DELETE "/api/phonemes/{{phoneme}}"
    Then the response status should be 204
    And the response body should be empty
    When I GET "/api/phonemes?language=en"
    Then the response list should not contain an item matching:
      """
      { "label": "/ʃ/" }
      """

  Scenario: A phoneme used by a sound cannot be deleted
    Given I am signed in as an admin
    When I DELETE "/api/phonemes/20000000-0000-4000-8000-000000000003"
    Then the response status should be 409
    And the error message should mention "sound"

  Scenario Outline: Contributors read phonemes but cannot change them
    Given I am signed in as a contributor
    When I send <method> "<url>" with the body <body>
    Then the response status should be 403

    Examples:
      | method | url                                                  | body                                     |
      | POST   | /api/phonemes                                        | { "languageCode": "en", "label": "x" }   |
      | PATCH  | /api/phonemes/20000000-0000-4000-8000-000000000001   | { "label": "x" }                         |
      | DELETE | /api/phonemes/20000000-0000-4000-8000-000000000001   | none                                     |

  Scenario: Anonymous callers cannot read phonemes
    Given I am not signed in
    When I GET "/api/phonemes?language=en"
    Then the response status should be 401

  # ── Graphemes ──────────────────────────────────────────────────────────────────────────────────────────────────

  Scenario: Listing a language's graphemes with their sounds, sorted by text
    Given I am signed in as a contributor
    When I GET "/api/graphemes?language=en&v=1"
    Then the response status should be 200
    And the response should be a list of 26 items
    And the response field "2" should equal { "id": "10000000-0000-4000-8000-000000000003", "languageCode": "en", "text": "c", "notes": "", "hasImage": false, "sounds": [{ "id": "30000000-0000-4000-8000-000000000003", "graphemeId": "10000000-0000-4000-8000-000000000003", "phoneme": { "id": "20000000-0000-4000-8000-000000000003", "label": "c", "ipa": null }, "hasAudio": false, "publicAudioUrl": null, "sortOrder": 0 }], "createdAt": "2026-10-13T00:00:00.000Z", "updatedAt": "2026-10-13T00:00:00.000Z" }
    And the response field "25.text" should equal "z"

  Scenario: Listing graphemes needs a language; an unknown one has none
    Given I am signed in as a contributor
    When I GET "/api/graphemes"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    When I GET "/api/graphemes?language=xx"
    Then the response status should be 200
    And the response should be a list of 0 items

  Scenario: Fetching one grapheme
    Given I am signed in as a contributor
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    And the response field "text" should equal "a"
    And the response field "sounds.0.phoneme.label" should equal "a"
    When I GET "/api/graphemes/99999999-0000-4000-8000-000000000001"
    Then the response status should be 404
    When I GET "/api/graphemes/not-a-uuid"
    Then the response status should be 400

  Scenario: Creating a grapheme
    Given I am signed in as an editor
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "en", "text": " sh " }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/graphemes/[0-9a-f-]{36}$"
    And the response should match:
      """
      { "languageCode": "en", "text": "sh", "notes": "", "hasImage": false, "sounds": [] }
      """
    When I GET the returned location
    Then the response status should be 200
    And the response field "text" should equal "sh"

  Scenario: Grapheme texts are unique per language, case-sensitively
    Given I am signed in as an editor
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "en", "text": "a" }
      """
    Then the response status should be 409
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "en", "text": "A", "notes": "capital" }
      """
    Then the response status should be 201
    And the response field "notes" should equal "capital"

  Scenario: A grapheme for an unknown language is a validation error
    Given I am signed in as an editor
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "xx", "text": "a" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["languageCode"]

  Scenario Outline: Rejecting invalid grapheme details
    Given I am signed in as an editor
    When I <method> "<url>" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | method | url                                                   | body                                          |
      | POST   | /api/graphemes                                        | { "languageCode": "en", "text": " " }         |
      | POST   | /api/graphemes                                        | { "languageCode": "en", "text": "x", "x": 1 } |
      | PATCH  | /api/graphemes/10000000-0000-4000-8000-000000000001   | { "languageCode": "fr" }                      |
      | PATCH  | /api/graphemes/10000000-0000-4000-8000-000000000001   | { "text": "" }                                |

  Scenario: Updating a grapheme's text and notes
    Given I am signed in as an editor
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with:
      """
      { "text": "ah", "notes": " as in father " }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "id": "10000000-0000-4000-8000-000000000001", "text": "ah", "notes": "as in father", "createdAt": "2026-10-13T00:00:00.000Z" }
      """
    And the response field "updatedAt" should match "^20\d\d-"
    And the response field "sounds" should be a list of 1 item

  Scenario: Renaming a grapheme to a taken text is a conflict; unknown graphemes are not found
    Given I am signed in as an editor
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with:
      """
      { "text": "b" }
      """
    Then the response status should be 409
    When I PATCH "/api/graphemes/99999999-0000-4000-8000-000000000001" with:
      """
      { "notes": "x" }
      """
    Then the response status should be 404
    When I DELETE "/api/graphemes/99999999-0000-4000-8000-000000000001"
    Then the response status should be 404

  Scenario: Deleting a grapheme deletes its sounds
    Given I am signed in as an editor
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000003"
    Then the response status should be 204
    And the response body should be empty
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000003"
    Then the response status should be 404
    When I DELETE "/api/phonemes/20000000-0000-4000-8000-000000000003"
    Then the response status should be 204

  # ── Sounds ─────────────────────────────────────────────────────────────────────────────────────────────────────

  Scenario: Adding a sound puts it last in the grapheme's order
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "/s/", "ipa": "s" }
      """
    And I remember the response field "id" as "s"
    And I POST "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds" with:
      """
      { "phonemeId": "{{s}}" }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/[0-9a-f-]{36}$"
    And the response should match:
      """
      { "graphemeId": "10000000-0000-4000-8000-000000000003", "phoneme": { "label": "/s/", "ipa": "s" }, "hasAudio": false, "sortOrder": 1 }
      """
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000003"
    Then the response field "sounds" should be a list of 2 items
    And the response field "sounds.1.phoneme.label" should equal "/s/"

  Scenario: A grapheme has a phoneme only once
    Given I am signed in as an editor
    When I POST "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds" with:
      """
      { "phonemeId": "20000000-0000-4000-8000-000000000003" }
      """
    Then the response status should be 409

  Scenario: A sound's phoneme must exist in the grapheme's language
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "fr", "label": "k" }
      """
    And I remember the response field "id" as "frenchK"
    And I POST "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds" with:
      """
      { "phonemeId": "{{frenchK}}" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["phonemeId"]
    When I POST "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds" with:
      """
      { "phonemeId": "99999999-0000-4000-8000-000000000001" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    When I POST "/api/graphemes/99999999-0000-4000-8000-000000000001/sounds" with:
      """
      { "phonemeId": "20000000-0000-4000-8000-000000000003" }
      """
    Then the response status should be 404

  Scenario: Reordering and relinking a sound
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "/s/" }
      """
    And I remember the response field "id" as "s"
    And I POST "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds" with:
      """
      { "phonemeId": "{{s}}" }
      """
    And I remember the response field "id" as "soundS"
    And I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003" with:
      """
      { "sortOrder": 5 }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "id": "30000000-0000-4000-8000-000000000003", "sortOrder": 5, "phoneme": { "label": "c" } }
      """
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000003"
    Then the response field "sounds.0.phoneme.label" should equal "/s/"
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "/k/" }
      """
    And I remember the response field "id" as "k"
    And I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003" with:
      """
      { "phonemeId": "{{k}}" }
      """
    Then the response status should be 200
    And the response field "phoneme.label" should equal "/k/"
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/{{soundS}}" with:
      """
      { "phonemeId": "{{k}}" }
      """
    Then the response status should be 409

  Scenario: Relinking a sound to a phoneme of another language is a validation error
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "fr", "label": "k" }
      """
    And I remember the response field "id" as "frenchK"
    And I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003" with:
      """
      { "phonemeId": "{{frenchK}}" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario Outline: Rejecting invalid sound details
    Given I am signed in as an editor
    When I <method> "<url>" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | method | url                                                                                             | body                    |
      | POST   | /api/graphemes/10000000-0000-4000-8000-000000000003/sounds                                      | { "phonemeId": "nope" } |
      | POST   | /api/graphemes/10000000-0000-4000-8000-000000000003/sounds                                      | { }                     |
      | PATCH  | /api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003 | { "sortOrder": -1 }     |
      | PATCH  | /api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003 | { "sortOrder": 1.5 }    |
      | PATCH  | /api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003 | { "audioKey": "x" }     |

  Scenario: A sound is addressed through its own grapheme only
    Given I am signed in as an editor
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000003" with:
      """
      { "sortOrder": 2 }
      """
    Then the response status should be 404
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000003"
    Then the response status should be 404
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/99999999-0000-4000-8000-000000000001"
    Then the response status should be 404

  Scenario: Deleting a sound
    Given I am signed in as an editor
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003"
    Then the response status should be 204
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000003"
    Then the response field "sounds" should be a list of 0 items

  Scenario Outline: Contributors read graphemes but cannot change them or their sounds
    Given I am signed in as a contributor
    When I send <method> "<url>" with the body <body>
    Then the response status should be 403

    Examples:
      | method | url                                                                                             | body                                                    |
      | POST   | /api/graphemes                                                                                  | { "languageCode": "en", "text": "x" }                   |
      | PATCH  | /api/graphemes/10000000-0000-4000-8000-000000000001                                             | { "notes": "x" }                                        |
      | DELETE | /api/graphemes/10000000-0000-4000-8000-000000000001                                             | none                                                    |
      | POST   | /api/graphemes/10000000-0000-4000-8000-000000000003/sounds                                      | { "phonemeId": "20000000-0000-4000-8000-000000000001" } |
      | PATCH  | /api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003 | { "sortOrder": 1 }                                      |
      | DELETE | /api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003 | none                                                    |

  Scenario: Anonymous callers cannot read graphemes
    Given I am not signed in
    When I GET "/api/graphemes?language=en"
    Then the response status should be 401

  # ── Words ──────────────────────────────────────────────────────────────────────────────────────────────────────
  # Sounds: a = 30000000-0000-4000-8000-000000000001, c = …03, d = …04, p = …16, t = …20.

  Scenario: Creating a word from sounds
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": " cat ", "segments": ["30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/words/[0-9a-f-]{36}$"
    And the response should match:
      """
      { "languageCode": "en", "text": "cat", "hasAudio": false }
      """
    And the response field "segments" should be a list of 3 items
    And the response field "segments.0" should equal { "position": 0, "sound": { "id": "30000000-0000-4000-8000-000000000003", "graphemeId": "10000000-0000-4000-8000-000000000003", "phoneme": { "id": "20000000-0000-4000-8000-000000000003", "label": "c", "ipa": null }, "hasAudio": false, "publicAudioUrl": null, "sortOrder": 0, "graphemeText": "c" } }
    And the response field "segments.2.sound.graphemeText" should equal "t"
    When I GET the returned location
    Then the response status should be 200
    And the response field "segments.1.sound.graphemeText" should equal "a"

  Scenario: A word may repeat a sound or have no segments
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "dad", "segments": ["30000000-0000-4000-8000-000000000004", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000004"] }
      """
    Then the response status should be 201
    And the response field "segments.2.position" should equal 2
    And the response field "segments.2.sound.graphemeText" should equal "d"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "hmm", "segments": [] }
      """
    Then the response status should be 201
    And the response field "segments" should be a list of 0 items

  Scenario: A word has a gloss and tags (spec 019)
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "gloss": " a small pet ", "tags": [" noun ", "animal"], "segments": [] }
      """
    Then the response status should be 201
    And the response should match:
      """
      { "text": "cat", "gloss": "a small pet", "tags": ["noun", "animal"] }
      """
    And I remember the response field "id" as "word"
    When I GET "/api/words?language=en"
    Then the response field "0.gloss" should equal "a small pet"
    And the response field "0.tags" should equal ["noun", "animal"]
    When I GET "/api/words/{{word}}"
    Then the response field "tags" should equal ["noun", "animal"]
    When I PATCH "/api/words/{{word}}" with:
      """
      { "tags": ["verb"] }
      """
    Then the response field "tags" should equal ["verb"]
    And the response field "gloss" should equal "a small pet"
    When I PATCH "/api/words/{{word}}" with:
      """
      { "gloss": "" }
      """
    Then the response field "gloss" should equal null
    And the response field "tags" should equal ["verb"]
    When I PATCH "/api/words/{{word}}" with:
      """
      { "tags": [] }
      """
    Then the response field "tags" should equal []
    When I PUT a "audio/ogg" file of 100 bytes to "/api/words/{{word}}/audio"
    Then the response status should be 200
    And the response field "tags" should equal []
    And the response field "gloss" should equal null

  Scenario: A word without a gloss or tags reads null and an empty list
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "dog", "segments": [] }
      """
    Then the response status should be 201
    And the response should match:
      """
      { "gloss": null, "tags": [] }
      """

  Scenario Outline: Rejecting an invalid gloss or tags
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "x", "segments": [], <extra> }
      """
    Then the response status should be 400

    Examples:
      | extra |
      | "gloss": "{{pad 1 kB}}" |
      | "tags": [" "] |
      | "tags": ["a", "a"] |
      | "tags": ["{{pad 1 kB}}"] |
      | "tags": "noun" |

  Scenario: More than 20 tags are refused
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "x", "segments": [], "tags": ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21"] }
      """
    Then the response status should be 400
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "x", "segments": [], "tags": ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20"] }
      """
    Then the response status should be 201

  Scenario: Words are listed by text
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "tap", "segments": [] }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": [] }
      """
    And I GET "/api/words?language=en"
    Then the response status should be 200
    And the response should be a list of 2 items
    And the response field "0.text" should equal "cat"
    And the response field "1.text" should equal "tap"
    When I GET "/api/words?language=fr"
    Then the response should be a list of 0 items
    When I GET "/api/words"
    Then the response status should be 400

  Scenario: Word texts are unique per language; the language must exist
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": [] }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": [] }
      """
    Then the response status should be 409
    When I POST "/api/words" with:
      """
      { "languageCode": "xx", "text": "cat", "segments": [] }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["languageCode"]

  Scenario: Every segment must be a sound of the word's language
    Given I am signed in as an editor
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "fr", "text": "ou" }
      """
    And I remember the response field "id" as "ou"
    And I POST "/api/phonemes" with:
      """
      { "languageCode": "fr", "label": "u" }
      """
    And I remember the response field "id" as "u"
    And I POST "/api/graphemes/{{ou}}/sounds" with:
      """
      { "phonemeId": "{{u}}" }
      """
    And I remember the response field "id" as "frenchSound"
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "you", "segments": ["30000000-0000-4000-8000-000000000025", "{{frenchSound}}"] }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["segments", 1]
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "you", "segments": ["99999999-0000-4000-8000-000000000001"] }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario Outline: Rejecting invalid word details
    Given I am signed in as an editor
    When I <method> "<url>" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | method | url                                              | body                                                           |
      | POST   | /api/words                                       | { "languageCode": "en", "text": "x" }                          |
      | POST   | /api/words                                       | { "languageCode": "en", "text": " ", "segments": [] }          |
      | POST   | /api/words                                       | { "languageCode": "en", "text": "x", "segments": ["nope"] }    |
      | POST   | /api/words                                       | { "languageCode": "en", "text": "x", "segments": [], "y": 1 }  |
      | PATCH  | /api/words/99999999-0000-4000-8000-000000000001  | { "languageCode": "fr" }                                       |
      | PATCH  | /api/words/99999999-0000-4000-8000-000000000001  | { "segments": "x" }                                            |

  Scenario: Updating a word's text and replacing its segments
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": ["30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    And I remember the response field "id" as "word"
    And I PATCH "/api/words/{{word}}" with:
      """
      { "text": "tap", "segments": ["30000000-0000-4000-8000-000000000020", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000016"] }
      """
    Then the response status should be 200
    And the response field "text" should equal "tap"
    And the response field "segments.2.sound.graphemeText" should equal "p"
    When I PATCH "/api/words/{{word}}" with:
      """
      { "segments": [] }
      """
    Then the response field "segments" should be a list of 0 items
    And the response field "text" should equal "tap"
    When I PATCH "/api/words/{{word}}" with:
      """
      { "segments": ["99999999-0000-4000-8000-000000000001"] }
      """
    Then the response status should be 400

  Scenario: Renaming a word to a taken text is a conflict; unknown words are not found
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": [] }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "tap", "segments": [] }
      """
    And I remember the response field "id" as "tap"
    And I PATCH "/api/words/{{tap}}" with:
      """
      { "text": "cat" }
      """
    Then the response status should be 409
    When I GET "/api/words/99999999-0000-4000-8000-000000000001"
    Then the response status should be 404
    When I PATCH "/api/words/99999999-0000-4000-8000-000000000001" with:
      """
      { "text": "x" }
      """
    Then the response status should be 404
    When I DELETE "/api/words/99999999-0000-4000-8000-000000000001"
    Then the response status should be 404
    When I GET "/api/words/not-a-uuid"
    Then the response status should be 400

  Scenario: Sounds and graphemes used by a word cannot be deleted until the word is
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": ["30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    And I remember the response field "id" as "word"
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000020/sounds/30000000-0000-4000-8000-000000000020"
    Then the response status should be 409
    And the error message should mention "word"
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000003"
    Then the response status should be 409
    When I DELETE "/api/words/{{word}}"
    Then the response status should be 204
    And the response body should be empty
    When I GET "/api/words/{{word}}"
    Then the response status should be 404
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000020/sounds/30000000-0000-4000-8000-000000000020"
    Then the response status should be 204

  Scenario Outline: Contributors read words but cannot change them
    Given I am signed in as a contributor
    When I send <method> "<url>" with the body <body>
    Then the response status should be 403

    Examples:
      | method | url                                              | body                                                    |
      | POST   | /api/words                                       | { "languageCode": "en", "text": "x", "segments": [] }   |
      | PATCH  | /api/words/99999999-0000-4000-8000-000000000001  | { "text": "x" }                                         |
      | DELETE | /api/words/99999999-0000-4000-8000-000000000001  | none                                                    |

  Scenario: Anonymous callers cannot read words
    Given I am not signed in
    When I GET "/api/words?language=en"
    Then the response status should be 401

  # ── Files: grapheme image, sound audio, word audio ─────────────────────────────────────────────────────────────

  Scenario: Uploading, serving and removing a grapheme image
    Given I am signed in as an editor
    When I PUT a "image/png" file of 300 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 200
    And the response should match:
      """
      { "id": "10000000-0000-4000-8000-000000000001", "text": "a", "hasImage": true }
      """
    And the response field "sounds" should be a list of 1 item
    And the object store should hold "graphemes/10000000-0000-4000-8000-000000000001/image.png"
    When I GET the file "/api/graphemes/10000000-0000-4000-8000-000000000001/image?v=2026-10-13T00:00:00.000Z"
    Then the response status should be 200
    And the response header "Content-Type" should be "image/png"
    And the response header "Cache-Control" should be "private, no-cache"
    And the response header "X-Content-Type-Options" should be "nosniff"
    And the response body should be the uploaded bytes
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 204
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000001/image.png"
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response field "hasImage" should equal false
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 404
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 204

  Scenario: Replacing a PNG image with a JPEG deletes the PNG
    Given I am signed in as an editor
    When I PUT a "image/png" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    And I PUT a "image/jpeg" file of 500 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 200
    And the object store should hold "graphemes/10000000-0000-4000-8000-000000000001/image.jpg"
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000001/image.png"
    When I GET the file "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response header "Content-Type" should be "image/jpeg"
    And the response body should be the uploaded bytes

  Scenario Outline: Accepted image types
    Given I am signed in as an editor
    When I PUT a "<type>" file to "/api/graphemes/10000000-0000-4000-8000-000000000002/image"
    Then the response status should be 200
    And the object store should hold "graphemes/10000000-0000-4000-8000-000000000002/image.<ext>"

    Examples:
      | type       | ext  |
      | image/png  | png  |
      | image/jpeg | jpg  |
      | image/webp | webp |

  Scenario Outline: Wrong image types are refused with 415
    Given I am signed in as an editor
    When I PUT a "<type>" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000001/image.png"

    Examples:
      | type            |
      | image/gif       |
      | image/svg+xml   |
      | audio/mpeg      |
      | video/webm      |
      | application/pdf |

  Scenario: Uploading, serving and removing a sound's audio
    Given the public API base is "https://cms-api.example.org"
    And I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 200
    And the response should be exactly:
      """
      { "id": "30000000-0000-4000-8000-000000000001", "graphemeId": "10000000-0000-4000-8000-000000000001", "phoneme": { "id": "20000000-0000-4000-8000-000000000001", "label": "a", "ipa": null }, "hasAudio": true, "publicAudioUrl": "https://cms-api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio", "sortOrder": 0 }
      """
    And the object store should hold "graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio.mp3"
    When I GET the file "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio?v=x-1"
    Then the response status should be 200
    And the response header "Content-Type" should be "audio/mpeg"
    And the response header "Cache-Control" should be "private, no-cache"
    And the response body should be the uploaded bytes
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response field "sounds.0.hasAudio" should equal true
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 204
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio.mp3"
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 404

  Scenario Outline: Accepted audio types and their aliases
    Given I am signed in as an editor
    When I PUT a "<type>" file to "/api/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio"
    Then the response status should be 200
    And the object store should hold "graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio.<ext>"
    When I GET the file "/api/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio"
    Then the response header "Content-Type" should be "<stored>"

    Examples:
      | type                    | ext  | stored     |
      | audio/mpeg              | mp3  | audio/mpeg |
      | audio/mp3               | mp3  | audio/mpeg |
      | audio/wav               | wav  | audio/wav  |
      | audio/x-wav             | wav  | audio/wav  |
      | audio/wave              | wav  | audio/wav  |
      | audio/vnd.wave          | wav  | audio/wav  |
      | audio/ogg               | ogg  | audio/ogg  |
      | audio/webm              | webm | audio/webm |
      | video/webm              | webm | audio/webm |
      | audio/webm;codecs=opus  | webm | audio/webm |

  Scenario Outline: Wrong audio types are refused with 415
    Given I am signed in as an editor
    When I PUT a "<type>" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 415

    Examples:
      | type       |
      | audio/flac |
      | image/png  |
      | text/plain |

  Scenario Outline: Audio whose bytes do not match its declared type is refused with 415
    Given I am signed in as an editor
    When I PUT a "<declared>" file with "<actual>" content to "<url>"
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"
    And the error message should mention "<declared>"

    Examples:
      | declared   | actual     | url                                                                                                                  |
      | audio/mpeg | audio/wav  | /api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio                |
      | audio/wav  | audio/ogg  | /api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio                |
      | audio/ogg  | audio/webm | /api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio                |
      | audio/webm | audio/mpeg | /api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio                |

  Scenario: A picture whose bytes are not its declared type is refused with 415, and the letter keeps no picture (Git Issue #149)
    Given I am signed in as an editor
    When I PUT a "image/png" file with "text/plain" content to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"
    And the error message should mention "image/png"
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response field "hasImage" should equal false

  Scenario: Replacing an MP3 with a WAV deletes the MP3
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I PUT a "audio/x-wav" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 200
    And the object store should hold "graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio.wav"
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio.mp3"

  Scenario: Uploading a file keeps its size with the key, and removing it clears the size (CLT-130)
    Given I am signed in as an editor
    Then the stored size of the grapheme "10000000-0000-4000-8000-000000000001" should be none
    When I PUT a "image/png" file of 300 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the stored size of the grapheme "10000000-0000-4000-8000-000000000001" should be 300
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the stored size of the sound "30000000-0000-4000-8000-000000000001" should be 1000
    When I PUT a "audio/mpeg" file of 1200 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the stored size of the sound "30000000-0000-4000-8000-000000000001" should be 1200
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the stored size of the sound "30000000-0000-4000-8000-000000000001" should be none
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the stored size of the grapheme "10000000-0000-4000-8000-000000000001" should be none
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": [] }
      """
    And I remember the response field "id" as "word"
    Then the stored size of the word "{{word}}" should be none
    When I PUT a "audio/ogg" file of 500 bytes to "/api/words/{{word}}/audio"
    Then the stored size of the word "{{word}}" should be 500
    When I DELETE "/api/words/{{word}}/audio"
    Then the stored size of the word "{{word}}" should be none

  Scenario: Uploading, replacing and removing a file stores or clears its fingerprint with the key (spec 019)
    Given I am signed in as an editor
    Then the stored fingerprint of the grapheme "10000000-0000-4000-8000-000000000001" should be none
    And the stored fingerprint of the sound "30000000-0000-4000-8000-000000000001" should be none
    When I PUT a "image/png" file of 300 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the stored fingerprint of the grapheme "10000000-0000-4000-8000-000000000001" should be set
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the stored fingerprint of the sound "30000000-0000-4000-8000-000000000001" should be set
    When I remember the stored fingerprint of the sound "30000000-0000-4000-8000-000000000001" as "first"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the stored fingerprint of the sound "30000000-0000-4000-8000-000000000001" should equal the remembered "first"
    When I PUT a "audio/mpeg" file of 1200 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the stored fingerprint of the sound "30000000-0000-4000-8000-000000000001" should not equal the remembered "first"
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the stored fingerprint of the sound "30000000-0000-4000-8000-000000000001" should be none
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the stored fingerprint of the grapheme "10000000-0000-4000-8000-000000000001" should be none
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": [] }
      """
    And I remember the response field "id" as "word"
    Then the stored fingerprint of the word "{{word}}" should be none
    When I PUT a "audio/ogg" file of 500 bytes to "/api/words/{{word}}/audio"
    Then the stored fingerprint of the word "{{word}}" should be set
    When I DELETE "/api/words/{{word}}/audio"
    Then the stored fingerprint of the word "{{word}}" should be none

  Scenario: A word's audio whose bytes do not match its declared type is refused with 415
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "at", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    And I remember the response field "id" as "word"
    And I PUT a "audio/ogg" file with "audio/mpeg" content to "/api/words/{{word}}/audio"
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"
    And the error message should mention "audio/ogg"

  Scenario: Uploading, serving and removing a word's audio
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "at", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    And I remember the response field "id" as "word"
    And I PUT a "audio/ogg" file of 2000 bytes to "/api/words/{{word}}/audio"
    Then the response status should be 200
    And the response should match:
      """
      { "text": "at", "hasAudio": true }
      """
    And the response field "segments" should be a list of 2 items
    And the object store should hold "words/{{word}}/audio.ogg"
    When I GET the file "/api/words/{{word}}/audio?v=1"
    Then the response header "Content-Type" should be "audio/ogg"
    And the response header "Cache-Control" should be "private, no-cache"
    And the response body should be the uploaded bytes
    When I DELETE "/api/words/{{word}}/audio"
    Then the response status should be 204
    And the object store should not hold "words/{{word}}/audio.ogg"
    When I GET "/api/words/{{word}}/audio"
    Then the response status should be 404

  Scenario: Deleting a grapheme, a sound or a word deletes its files
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "hmm", "segments": [] }
      """
    And I remember the response field "id" as "word"
    And I PUT a "audio/mpeg" file to "/api/words/{{word}}/audio"
    And I PUT a "image/webp" file to "/api/graphemes/10000000-0000-4000-8000-000000000003/image"
    And I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    And I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio"
    And I DELETE "/api/words/{{word}}"
    Then the response status should be 204
    And the object store should not hold "words/{{word}}/audio.mp3"
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000003"
    Then the response status should be 204
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000003/image.webp"
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio.mp3"
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002"
    Then the response status should be 204
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio.mp3"

  Scenario: A file over the limit is refused with 413 and nothing is stored
    Given media uploads are limited to 100 bytes
    And I am signed in as an editor
    When I PUT a "image/png" file of 101 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 413
    And the error code should be "PAYLOAD_TOO_LARGE"
    And the object store should not hold "graphemes/10000000-0000-4000-8000-000000000001/image.png"
    When I PUT a "image/png" file of 100 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 200

  Scenario: The default limit is 5 MB
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 5242881 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 413

  Scenario: Malformed uploads are refused
    Given I am signed in as an editor
    When I PUT a multipart form without a file to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 400
    When I PUT a "image/png" file as the field "image" to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 400
    When I PUT an empty "image/png" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 400
    When I send PUT "/api/graphemes/10000000-0000-4000-8000-000000000001/image" with the body { "file": "x" }
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"

  Scenario: Files of unknown things are not found
    Given I am signed in as an editor
    When I PUT a "image/png" file to "/api/graphemes/99999999-0000-4000-8000-000000000001/image"
    Then the response status should be 404
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000003/audio"
    Then the response status should be 404
    When I PUT a "audio/mpeg" file to "/api/words/99999999-0000-4000-8000-000000000001/audio"
    Then the response status should be 404
    When I GET "/api/words/99999999-0000-4000-8000-000000000001/audio"
    Then the response status should be 404
    When I DELETE "/api/graphemes/99999999-0000-4000-8000-000000000001/image"
    Then the response status should be 404
    When I PUT a "image/png" file to "/api/graphemes/not-a-uuid/image"
    Then the response status should be 400

  Scenario Outline: Contributors may fetch files but not change them
    Given I am signed in as a contributor
    When I send <method> "<url>" with the body none
    Then the response status should be 403

    Examples:
      | method | url                                                                                                   |
      | PUT    | /api/graphemes/10000000-0000-4000-8000-000000000001/image                                             |
      | DELETE | /api/graphemes/10000000-0000-4000-8000-000000000001/image                                             |
      | PUT    | /api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio |
      | DELETE | /api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio |
      | PUT    | /api/words/99999999-0000-4000-8000-000000000001/audio                                                 |
      | DELETE | /api/words/99999999-0000-4000-8000-000000000001/audio                                                 |

  Scenario: Contributors can fetch a file; anonymous callers cannot
    Given I am signed in as an editor
    When I PUT a "image/png" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Given I am signed in as a contributor
    When I GET the file "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 200
    Given I am not signed in
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 401

  # ── QA follow-ups (T017) ───────────────────────────────────────────────────────────────────────────────────────

  Scenario: A file whose stored object is gone is not found, though the row still points to it
    Given I am signed in as an editor
    When I PUT a "image/png" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    And the stored object "graphemes/10000000-0000-4000-8000-000000000001/image.png" disappears
    And I GET "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario Outline: A malformed percent-escape in a phonics path is a 400
    Given I am signed in as an editor
    When I GET "<url>"
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"

    Examples:
      | url                                                                          |
      | /api/graphemes/%E0%A4%A                                                      |
      | /api/graphemes/%ZZ/image                                                     |
      | /api/graphemes/10000000-0000-4000-8000-000000000001/sounds/%E0%A4%A/audio    |
      | /api/words/%E0%A4%A                                                          |
      | /api/words/%ZZ/audio                                                         |

  Scenario: Renaming a grapheme, a phoneme or a word to its current value succeeds
    Given I am signed in as an editor
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with:
      """
      { "text": "a" }
      """
    Then the response status should be 200
    And the response field "text" should equal "a"
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "label": "a" }
      """
    Then the response status should be 200
    And the response field "label" should equal "a"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": [] }
      """
    And I remember the response field "id" as "word"
    And I PATCH "/api/words/{{word}}" with:
      """
      { "text": "cat" }
      """
    Then the response status should be 200
    And the response field "text" should equal "cat"

  Scenario: A grapheme's update time changes with its image and not with its sounds
    Given I am signed in as an editor
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000003"
    And I remember the response field "updatedAt" as "fixture"
    And I PUT a "image/png" file to "/api/graphemes/10000000-0000-4000-8000-000000000003/image"
    Then the response field "updatedAt" should differ from the remembered "fixture"
    And I remember the response field "updatedAt" as "afterImage"
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "en", "label": "/s/" }
      """
    And I remember the response field "id" as "s"
    And I POST "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds" with:
      """
      { "phonemeId": "{{s}}" }
      """
    And I remember the response field "id" as "sound"
    And I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/{{sound}}" with:
      """
      { "sortOrder": 7 }
      """
    And I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/{{sound}}/audio"
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/{{sound}}/audio"
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/{{sound}}"
    And I GET "/api/graphemes/10000000-0000-4000-8000-000000000003"
    Then the response field "updatedAt" should be the remembered "afterImage"
