Feature: Public syllable and sentence audio (Git Issue #114, contract §4)
  A game plays the recording of a syllable or sentence picked into its gameplay data without the CMS session, from its
  own origin, as it plays a word's. The public paths answer any origin without credentials (errors and preflights
  too), with the stored type, `Cache-Control: no-cache` and a strong ETag.

  Background:
    Given I am signed in as an editor
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ka" }
      """
    And I remember the response field "id" as "ka"
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "The cat sat." }
      """
    And I remember the response field "id" as "sat"

  Scenario: Anyone fetches a syllable's recording without credentials, from any origin
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/syllables/{{ka}}/audio"
    And I GET the file "/api/public/syllables/{{ka}}/audio" without credentials from origin "https://game.example.net"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "audio/mpeg"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Credentials" should be absent
    And the response header "Cache-Control" should be "no-cache"
    And the response header "ETag" should be the SHA-256 of the uploaded bytes
    And the response header "Vary" should not contain "*"

  Scenario: Anyone fetches a sentence's recording without credentials, from any origin
    When I PUT a "audio/ogg" file of 2000 bytes to "/api/sentences/{{sat}}/audio"
    And I GET the file "/api/public/sentences/{{sat}}/audio" without credentials from origin "http://localhost:5720"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "audio/ogg"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"
    And the response header "ETag" should be the SHA-256 of the uploaded bytes

  Scenario: A matching If-None-Match is a 304 without a body; a replaced file gets a new ETag
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{sat}}/audio"
    And I GET the file "/api/public/sentences/{{sat}}/audio" without credentials
    And I remember the response header "ETag" as "etag"
    And I GET the file "/api/public/sentences/{{sat}}/audio" without credentials with the header "If-None-Match" set to "{{etag}}"
    Then the response status should be 304
    And the file body should be empty
    And the response header "Access-Control-Allow-Origin" should be "*"
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/sentences/{{sat}}/audio"
    And I GET the file "/api/public/sentences/{{sat}}/audio" without credentials with the header "If-None-Match" set to "{{etag}}"
    Then the response status should be 200
    And the response header "ETag" should differ from the remembered "etag"

  Scenario Outline: No recording or an unknown id is a 404, readable from any origin
    Given I am not signed in
    When I GET "<path>" from origin "http://localhost:5720"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"

    Examples:
      | path                                                             |
      | /api/public/syllables/{{ka}}/audio                               |
      | /api/public/sentences/{{sat}}/audio                              |
      | /api/public/syllables/99999999-0000-4000-8000-000000000001/audio |
      | /api/public/sentences/99999999-0000-4000-8000-000000000001/audio |

  Scenario Outline: A non-UUID id is a 400
    When I GET "<path>" without credentials
    Then the response status should be 400

    Examples:
      | path                                  |
      | /api/public/syllables/not-a-uuid/audio |
      | /api/public/sentences/not-a-uuid/audio |

  Scenario: A preflight from any origin is answered
    When I send a preflight request for GET "/api/public/sentences/{{sat}}/audio" from origin "https://game.example.net"
    Then the response status should be 204
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Credentials" should be absent
