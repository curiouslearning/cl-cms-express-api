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
