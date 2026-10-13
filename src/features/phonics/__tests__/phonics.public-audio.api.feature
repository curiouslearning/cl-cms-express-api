Feature: Public phonics audio (spec 011, contract v3 §5)
  A launched game fetches the audio of a grapheme sound or a word without the CMS session, from its own origin. The
  public paths answer any origin without credentials (errors and preflights too), with the stored type,
  `Cache-Control: no-cache` and an ETag, and never `Vary: *` (a service worker's `cache.add` rejects it). Seed: grapheme "a" 10000000-…01 with sound 30000000-…01, grapheme "b"
  10000000-…02 with sound 30000000-…02; no seeded audio.

  Scenario: Anyone fetches a sound's audio without credentials, from any origin
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials from origin "http://localhost:8080"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "audio/mpeg"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Credentials" should be absent
    And the response header "Cache-Control" should be "no-cache"
    And the response header "ETag" should be the SHA-256 of the uploaded bytes
    And the response header "X-Content-Type-Options" should be "nosniff"
    And the response header "Vary" should not contain "*"

  Scenario: Anyone fetches a word's audio without credentials, from any origin
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002"] }
      """
    And I remember the response field "id" as "word"
    And I PUT a "audio/ogg" file of 2000 bytes to "/api/words/{{word}}/audio"
    And I GET the file "/api/public/words/{{word}}/audio" without credentials from origin "https://game.example.net"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "audio/ogg"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Credentials" should be absent
    And the response header "Cache-Control" should be "no-cache"
    And the response header "ETag" should be the SHA-256 of the uploaded bytes

  Scenario: A matching If-None-Match is a 304 without a body; a replaced file gets a new ETag
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    And I remember the response header "ETag" as "etag"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials from origin "http://localhost:8080" with the header "If-None-Match" set to "{{etag}}"
    Then the response status should be 304
    And the file body should be empty
    And the response header "ETag" should be the remembered "etag"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"
    And the response header "Vary" should not contain "*"
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials with the header "If-None-Match" set to "W/{{etag}}"
    Then the response status should be 304
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials with the header "If-None-Match" set to "\"other\", {{etag}}"
    Then the response status should be 304
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials with the header "If-None-Match" set to "\"other\""
    Then the response status should be 200
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials with the header "If-None-Match" set to "{{etag}}"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "ETag" should differ from the remembered "etag"
    When I PUT a "audio/wav" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    Then the response status should be 200
    And the response header "Content-Type" should be "audio/wav"
    And the response body should be the uploaded bytes

  Scenario Outline: A preflight from any origin is answered for the public audio paths
    When I send a preflight request for GET "<path>" from origin "https://game.example.net"
    Then the response status should be 204
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Methods" should be "GET, OPTIONS"
    And the response header "Access-Control-Allow-Credentials" should be absent

    Examples:
      | path                                                                                                         |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio |
      | /api/public/words/99999999-0000-4000-8000-000000000001/audio                                                 |

  Scenario: The CMS's own origin and session do not turn public audio into a credentialed response
    Given I sign in with a session as an editor
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" from origin "https://cms.example.org"
    Then the response status should be 200
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Credentials" should be absent

  Scenario Outline: Unknown ids, a sound of another grapheme and no audio are 404s, readable from any origin
    Given I am not signed in
    When I GET "<path>" from origin "http://localhost:8080"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"

    Examples:
      | path                                                                                                         |
      | /api/public/graphemes/99999999-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/99999999-0000-4000-8000-000000000001/audio |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000001/audio |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio |
      | /api/public/words/99999999-0000-4000-8000-000000000001/audio                                                 |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds                                            |
      | /api/public/words                                                                                            |

  Scenario: A sound of another grapheme is never served, even when it has audio
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/public/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: A word without audio, removed audio and a vanished stored file are 404s
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ba", "segments": [] }
      """
    And I remember the response field "id" as "word"
    And I GET "/api/public/words/{{word}}/audio" without credentials
    Then the response status should be 404
    When I PUT a "audio/mpeg" file to "/api/words/{{word}}/audio"
    And I DELETE "/api/words/{{word}}/audio"
    And I GET "/api/public/words/{{word}}/audio" without credentials
    Then the response status should be 404
    When I PUT a "audio/webm" file to "/api/words/{{word}}/audio"
    And the stored object "words/{{word}}/audio.webm" disappears
    And I GET "/api/public/words/{{word}}/audio" without credentials
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario Outline: A malformed id is a 400, readable from any origin
    Given I am not signed in
    When I GET "<path>" from origin "http://localhost:8080"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response header "Access-Control-Allow-Origin" should be "*"

    Examples:
      | path                                                                               |
      | /api/public/graphemes/not-a-uuid/sounds/30000000-0000-4000-8000-000000000001/audio |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/not-a-uuid/audio |
      | /api/public/words/not-a-uuid/audio                                                 |

  Scenario: The public audio paths keep their any-origin treatment in any letter case
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/API/Public/Graphemes/10000000-0000-4000-8000-000000000001/Sounds/30000000-0000-4000-8000-000000000001/Audio" from origin "https://game.example.net"
    Then the response status should be 200
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"

  Scenario: The public audio paths are rate limited like the rest of /api
    Given the rate limits are 2 requests and 10 sign-ins per minute
    When I GET "/api/public/words/99999999-0000-4000-8000-000000000001/audio" 3 times
    Then the response status should be 429
    And the error code should be "TOO_MANY_REQUESTS"
    And the response header "Access-Control-Allow-Origin" should be "*"

  Scenario Outline: Every object-store driver serves the same responses (<driver>)
    Given the object store is the <driver> driver
    And I am signed in as an editor
    When I PUT a "audio/wav" file of 1500 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials from origin "http://localhost:8080"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "audio/wav"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"
    And the response header "ETag" should be the SHA-256 of the uploaded bytes
    And the response header "Vary" should not contain "*"
    And I remember the response header "ETag" as "etag"
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials with the header "If-None-Match" set to "{{etag}}"
    Then the response status should be 304
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    Then the response status should be 404

    Examples:
      | driver |
      | memory |
      | local  |
      | gcs    |
