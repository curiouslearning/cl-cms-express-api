Feature: Sentence audio and usages (spec 019, contract §5)
  A sentence has at most one audio file, and every one it had stays in the store (Git Issue #39). The stored
  fingerprint is written with the key (from the object store's checksum, never from reading the file), and the library
  list shows the audio at once.

  Background:
    Given I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I eat" }
      """
    And I remember the response field "id" as "ba"

  Scenario: Uploading audio links it, stores the fingerprint and shows in the library list at once
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{ba}}/audio"
    Then the response status should be 200
    And the response field "hasAudio" should equal true
    And the stored fingerprint of the sentence "{{ba}}" should be set
    And the stored size of the sentence "{{ba}}" should be 1000
    And the object store should hold 1 "mp3" file under "sentences/{{ba}}/audio/"
    When I GET "/api/library/assets?language=en&type=sentence&audio=linked"
    Then the response field "total" should equal 1
    And the response field "items.0.audioUrl" should equal "/api/sentences/{{ba}}/audio"
    When I GET "/api/library/summary?language=en"
    Then the response field "counts.sentence.missingAudio" should equal 0

  Scenario: Fetching the audio gives the bytes, the stored type and a revalidating cache header
    When I PUT a "audio/ogg" file of 2000 bytes to "/api/sentences/{{ba}}/audio"
    And I GET the file "/api/sentences/{{ba}}/audio"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "audio/ogg"
    And the response header "Cache-Control" should be "private, no-cache"

  Scenario: Replacing the audio keeps the files it had, whatever their type (Git Issue #39)
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{ba}}/audio"
    And I remember the stored fingerprint of the sentence "{{ba}}" as "first"
    And I PUT a "audio/mpeg" file of 2000 bytes to "/api/sentences/{{ba}}/audio"
    Then the stored fingerprint of the sentence "{{ba}}" should not equal the remembered "first"
    When I PUT a "audio/wav" file of 500 bytes to "/api/sentences/{{ba}}/audio"
    Then the object store should hold 1 "wav" file under "sentences/{{ba}}/audio/"
    And the object store should hold 2 "mp3" files under "sentences/{{ba}}/audio/"

  Scenario: Removing the audio is idempotent and clears the fingerprint
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{ba}}/audio"
    And I DELETE "/api/sentences/{{ba}}/audio"
    Then the response status should be 204
    And the stored fingerprint of the sentence "{{ba}}" should be none
    And the stored size of the sentence "{{ba}}" should be none
    And the object store should hold 1 "mp3" file under "sentences/{{ba}}/audio/"
    When I DELETE "/api/sentences/{{ba}}/audio"
    Then the response status should be 204
    When I GET the file "/api/sentences/{{ba}}/audio"
    Then the response status should be 404

  Scenario: Audio of an unknown sentence, a wrong type, an empty or missing file
    When I PUT a "audio/mpeg" file of 100 bytes to "/api/sentences/10000000-0000-4000-8000-0000000000ff/audio"
    Then the response status should be 404
    When I DELETE "/api/sentences/10000000-0000-4000-8000-0000000000ff/audio"
    Then the response status should be 404
    When I PUT a "text/plain" file of 100 bytes to "/api/sentences/{{ba}}/audio"
    Then the response status should be 415
    When I PUT an empty "audio/mpeg" file to "/api/sentences/{{ba}}/audio"
    Then the response status should be 400
    When I PUT a multipart form without a file to "/api/sentences/{{ba}}/audio"
    Then the response status should be 400
    When I PUT a "audio/mpeg" file of 100 bytes to "/api/sentences/not-a-uuid/audio"
    Then the response status should be 400

  Scenario: An upload over the limit is refused
    Given media uploads are limited to 1000 bytes
    And I am signed in as an editor
    When I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "I run" }
      """
    And I remember the response field "id" as "bu"
    And I PUT a "audio/mpeg" file of 2000 bytes to "/api/sentences/{{bu}}/audio"
    Then the response status should be 413

  Scenario: Contributors read the audio but cannot change it
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{ba}}/audio"
    Given I am signed in as a contributor
    When I GET the file "/api/sentences/{{ba}}/audio"
    Then the response status should be 200
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{ba}}/audio"
    Then the response status should be 403
    When I DELETE "/api/sentences/{{ba}}/audio"
    Then the response status should be 403

  Scenario: Deleting the sentence keeps its recording in the store (Git Issue #39)
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/sentences/{{ba}}/audio"
    And I DELETE "/api/sentences/{{ba}}"
    Then the response status should be 204
    And the object store should hold 1 "mp3" file under "sentences/{{ba}}/audio/"

  Scenario: A sentence's usages are empty until a game can reference sentences
    When I GET "/api/sentences/{{ba}}/usages"
    Then the response status should be 200
    And the response should be a list of 0 items
    When I GET "/api/sentences/10000000-0000-4000-8000-0000000000ff/usages"
    Then the response status should be 404

  Scenario Outline: Audio whose bytes do not match its declared type is refused with 415 and stores nothing
    When I PUT a "<declared>" file with "<actual>" content to "/api/sentences/{{ba}}/audio"
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"
    And the object store should hold 0 "<ext>" files under "sentences/{{ba}}/"

    Examples:
      | declared   | actual     | ext  |
      | audio/mpeg | audio/wav  | mp3  |
      | audio/wav  | audio/ogg  | wav  |
      | audio/ogg  | audio/webm | ogg  |
      | audio/webm | audio/mpeg | webm |

  Scenario Outline: Each audio type is accepted with its real header
    When I PUT a "<declared>" file to "/api/sentences/{{ba}}/audio"
    Then the response status should be 200

    Examples:
      | declared   |
      | audio/mpeg |
      | audio/wav  |
      | audio/ogg  |
      | audio/webm |
