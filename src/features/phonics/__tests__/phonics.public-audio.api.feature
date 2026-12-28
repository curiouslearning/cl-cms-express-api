Feature: Public phonics audio (spec 011, contract v3 §5)
  A launched game fetches the audio of a grapheme sound or a word without the CMS session, from its own origin. The
  public paths answer any origin without credentials (errors and preflights too), with the stored type,
  `Cache-Control: no-cache` and an ETag, and never `Vary: *` (a service worker's `cache.add` rejects it). Seed: grapheme "a" 10000000-…01 with sound 30000000-…01, grapheme "b"
  10000000-…02 with sound 30000000-…02; no seeded audio.

  Scenario: Anyone fetches a sound's audio without credentials, from any origin
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials from origin "http://localhost:5720"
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
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials from origin "http://localhost:5720" with the header "If-None-Match" set to "{{etag}}"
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
    And the response header "Cache-Control" should be "no-cache"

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
    When I GET "<path>" from origin "http://localhost:5720"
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
    And the stored objects under "words/{{word}}/audio/" disappear
    And I GET "/api/public/words/{{word}}/audio" without credentials
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario Outline: A malformed id is a 400, readable from any origin
    Given I am not signed in
    When I GET "<path>" from origin "http://localhost:5720"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"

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
    And the response header "Cache-Control" should be "no-cache"
    When I GET "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" 1 times
    Then the response status should be 429
    And the response header "Cache-Control" should be "no-cache"

  Scenario Outline: Every object-store driver serves the same responses (<driver>)
    Given the object store is the <driver> driver
    And I am signed in as an editor
    When I PUT a "audio/wav" file of 1500 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials from origin "http://localhost:5720"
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

  # ── publicAudioUrl on sounds and words ───────────────────────────────────────────────────────────────────────────

  Scenario: Sounds and words without audio carry a null publicAudioUrl
    Given I am signed in as an editor
    When I GET "/api/graphemes?language=en"
    Then the response field "0.sounds.0.publicAudioUrl" should equal null
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response field "sounds.0.publicAudioUrl" should equal null
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001" with:
      """
      { "sortOrder": 3 }
      """
    Then the response field "publicAudioUrl" should equal null
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": ["30000000-0000-4000-8000-000000000001"] }
      """
    Then the response field "publicAudioUrl" should equal null
    And the response field "segments.0.sound.publicAudioUrl" should equal null

  Scenario: With audio, sounds and words carry the absolute public link, from the request's origin by default
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response field "publicAudioUrl" should match "^http://127\.0\.0\.1:\d+/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio$"
    When I GET the file at the response field "publicAudioUrl" without credentials
    Then the response status should be 200
    And the response body should be the uploaded bytes
    When I GET "/api/graphemes?language=en"
    Then the response field "0.sounds.0.publicAudioUrl" should match "^http://127\.0\.0\.1:\d+/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio$"
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001" with:
      """
      { "sortOrder": 2 }
      """
    Then the response field "publicAudioUrl" should match "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio$"
    When I PUT a "image/png" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response field "sounds.0.publicAudioUrl" should match "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio$"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002"] }
      """
    And I remember the response field "id" as "word"
    Then the response field "publicAudioUrl" should equal null
    And the response field "segments.0.sound.publicAudioUrl" should match "^http://127\.0\.0\.1:\d+/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio$"
    And the response field "segments.1.sound.publicAudioUrl" should equal null
    When I PUT a "audio/ogg" file of 500 bytes to "/api/words/{{word}}/audio"
    Then the response field "publicAudioUrl" should match "^http://127\.0\.0\.1:\d+/api/public/words/[0-9a-f-]{36}/audio$"
    And the response field "publicAudioUrl" should end with "/api/public/words/{{word}}/audio"
    When I GET the file at the response field "publicAudioUrl" without credentials
    Then the response status should be 200
    And the response header "Content-Type" should be "audio/ogg"
    And the response body should be the uploaded bytes
    When I GET "/api/words/{{word}}"
    Then the response field "publicAudioUrl" should end with "/api/public/words/{{word}}/audio"
    When I PATCH "/api/words/{{word}}" with:
      """
      { "text": "abba" }
      """
    Then the response field "publicAudioUrl" should end with "/api/public/words/{{word}}/audio"
    When I GET "/api/words?language=en"
    Then the response field "0.publicAudioUrl" should end with "/api/public/words/{{word}}/audio"
    When I DELETE "/api/words/{{word}}/audio"
    And I GET "/api/words/{{word}}"
    Then the response field "publicAudioUrl" should equal null
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response field "sounds.0.publicAudioUrl" should equal null

  Scenario: PUBLIC_API_BASE sets the origin of audio links
    Given the public API base is "https://cms-api.example.org"
    And I am signed in as an editor
    When I PUT a "audio/wav" file to "/api/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio"
    Then the response field "publicAudioUrl" should equal "https://cms-api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "b", "segments": ["30000000-0000-4000-8000-000000000002"] }
      """
    And I remember the response field "id" as "word"
    Then the response field "segments.0.sound.publicAudioUrl" should equal "https://cms-api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000002/sounds/30000000-0000-4000-8000-000000000002/audio"
    When I PUT a "audio/mpeg" file to "/api/words/{{word}}/audio"
    Then the response field "publicAudioUrl" should equal "https://cms-api.example.org/api/public/words/{{word}}/audio"

  # ── QA round 1 (T006) ───────────────────────────────────────────────────────────────────────────────────────────

  Scenario: HEAD answers like GET without the body, and If-None-Match "*" is a 304
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I send HEAD "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    Then the response status should be 200
    And the response should have no body bytes
    And the response header "Content-Type" should be "audio/mpeg"
    And the response header "Content-Length" should be "1000"
    And the response header "ETag" should be the SHA-256 of the uploaded bytes
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials with the header "If-None-Match" set to "*"
    Then the response status should be 304
    And the file body should be empty

  Scenario Outline: Write methods on the public audio paths are 404s and leave the stored audio alone
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": [] }
      """
    And I remember the response field "id" as "word"
    And I PUT a "audio/ogg" file of 800 bytes to "/api/words/{{word}}/audio"
    And I send <method> "/api/public/words/{{word}}/audio" with the body <body>
    Then the response status should be 404
    And the response header "Access-Control-Allow-Origin" should be "*"
    When I send <method> "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" with the body <body>
    Then the response status should be 404
    When I GET the file "/api/public/words/{{word}}/audio" without credentials
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "audio/ogg"
    And the object store should hold 1 "mp3" file under "graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio/"
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response field "sounds.0.hasAudio" should equal true

    Examples:
      | method | body       |
      | PUT    | { "a": 1 } |
      | POST   | { "a": 1 } |
      | PATCH  | { "a": 1 } |
      | DELETE | none       |

  Scenario Outline: Traversal and encoded slashes in the public audio paths are 404s
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the raw path "<path>" without credentials from origin "https://game.example.net"
    Then the raw response status should be 404
    And the raw response header "Access-Control-Allow-Origin" should be "*"
    And the raw response header "Cache-Control" should be "no-cache"

    Examples:
      | path                                                                                                                                       |
      | /api/public/words/99999999-0000-4000-8000-000000000001/../../graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000001%2Fsounds%2F30000000-0000-4000-8000-000000000001%2Faudio                         |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001%2Faudio                             |
      | /api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio/..                            |
      | /api/public/words/%2e%2e%2fgraphemes%2f10000000-0000-4000-8000-000000000001%2fsounds%2f30000000-0000-4000-8000-000000000001%2faudio         |

  Scenario: A newly added sound carries a null publicAudioUrl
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
    Then the response status should be 201
    And the response field "hasAudio" should equal false
    And the response field "publicAudioUrl" should equal null

  Scenario: Behind a trusted proxy, X-Forwarded-Proto and X-Forwarded-Host set the origin of public links
    Given the API trusts 1 proxy hop
    And I am signed in as an editor
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/graphemes/10000000-0000-4000-8000-000000000001" with the headers:
      | name              | value                   |
      | X-Forwarded-Proto | https                   |
      | X-Forwarded-Host  | cms-api.example.org     |
    Then the response field "sounds.0.publicAudioUrl" should equal "https://cms-api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents" with the headers:
      | name              | value                   |
      | X-Forwarded-Proto | https                   |
      | X-Forwarded-Host  | cms-api.example.org     |
    Then the response field "0.publicUrl" should equal "https://cms-api.example.org/api/public/contents/50000000-0000-4000-8000-000000000001"

  Scenario: Without a trusted proxy, X-Forwarded headers do not change public links
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/graphemes/10000000-0000-4000-8000-000000000001" with the headers:
      | name              | value               |
      | X-Forwarded-Proto | https               |
      | X-Forwarded-Host  | evil.example.org    |
    Then the response field "sounds.0.publicAudioUrl" should match "^http://127\.0\.0\.1:\d+/api/public/graphemes/"

  # ── The public grapheme image (spec 017, contract §6.4) ─────────────────────────────────────────────────────────

  Scenario: Anyone fetches a grapheme's image without credentials, from any origin, revalidated by ETag
    Given I am signed in as an editor
    When I PUT a "image/png" file of 1500 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/image" without credentials from origin "http://localhost:5720"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "image/png"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Allow-Credentials" should be absent
    And the response header "Cache-Control" should be "no-cache"
    And the response header "ETag" should be the SHA-256 of the uploaded bytes
    And I remember the response header "ETag" as "etag"
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/image" without credentials with the header "If-None-Match" set to "{{etag}}"
    Then the response status should be 304
    And the file body should be empty

  Scenario: An unknown grapheme or one without an image is a 404 for any origin; a malformed id 400
    When I GET "/api/public/graphemes/10000000-0000-4000-8000-000000000002/image" from origin "http://localhost:5720"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-cache"
    When I GET "/api/public/graphemes/10000000-0000-4000-8000-0000000000ff/image" from origin "http://localhost:5720"
    Then the response status should be 404
    When I GET "/api/public/graphemes/not-a-uuid/image" from origin "http://localhost:5720"
    Then the response status should be 400
