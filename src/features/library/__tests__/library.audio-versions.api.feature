Feature: An asset's recordings, numbered and kept, through the API (Git Issue #39, R-60)
  Every recording a word, syllable, sentence or grapheme's sound has served is a version: replacing it, removing it or
  deleting the asset keeps them all. The numbering and failure rules are in `library.audio-versions.service.feature`; this
  suite checks the HTTP wiring of each kind.

  Background:
    Given I am signed in as an editor

  Scenario Outline: Replacing, removing and deleting keep every recording of a <kind>
    When I POST "<url>" with:
      """
      { "languageCode": "en", "text": "bam"<more> }
      """
    And I remember the response field "id" as "asset"
    And I PUT a "audio/mpeg" file of 1000 bytes to "<url>/{{asset}}/audio"
    And I PUT a "audio/wav" file of 2000 bytes to "<url>/{{asset}}/audio"
    And I GET "/api/library/assets/{{asset}}/audio-versions"
    Then the response status should be 200
    And the response should be a list of 2 items
    And the response field "0.version" should equal 2
    And the response field "0.current" should equal true
    And the response field "0.assetType" should equal "<kind>"
    And the response field "0.soundId" should equal null
    And the response field "0.contentType" should equal "audio/wav"
    And the response field "0.bytes" should equal 2000
    And the response field "0.note" should equal null
    And the response field "0.uploadedBy" should equal "editor@curiouslearning.org"
    And the response field "1.version" should equal 1
    And the response field "1.current" should equal false
    And I remember the response field "0.id" as "second"
    And I remember the response field "1.id" as "first"
    When I GET the file "/api/library/audio-versions/{{second}}/file"
    Then the response status should be 200
    And the response body should be the uploaded bytes
    And the response header "Content-Type" should be "audio/wav"
    And the response header "Cache-Control" should be "private, no-cache"
    When I DELETE "<url>/{{asset}}/audio"
    And I DELETE "<url>/{{asset}}"
    Then the response status should be 204
    When I GET "/api/library/assets/{{asset}}/audio-versions"
    Then the response should be a list of 2 items
    And the response field "0.current" should equal false
    When I GET the file "/api/library/audio-versions/{{first}}/file"
    Then the response status should be 200
    And the response header "Content-Type" should be "audio/mpeg"

    Examples:
      | kind     | url            | more             |
      | word     | /api/words     | , "segments": [] |
      | syllable | /api/syllables |                  |
      | sentence | /api/sentences |                  |

  Scenario: A grapheme's recordings are listed per sound, and kept when the grapheme is deleted
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I PUT a "audio/mpeg" file of 1500 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response status should be 204
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response should be a list of 2 items
    And the response field "0.assetType" should equal "grapheme"
    And the response field "0.soundId" should equal "30000000-0000-4000-8000-000000000001"
    And the response field "0.version" should equal 2
    And the response field "1.version" should equal 1

  Scenario: A token's recording is a version once a person accepts it, in the name of the token's owner
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Given I am not signed in
    And I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I remember the response field "id" as "draft"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response should be a list of 1 items
    Given I am not signed in
    And I am signed in as an editor
    When I POST "/api/library/media-drafts/{{draft}}/accept"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response should be a list of 2 items
    And the response field "0.current" should equal true
    And the response field "0.uploadedBy" should equal "admin@curiouslearning.org"
    And the response field "1.uploadedBy" should equal "editor@curiouslearning.org"

  Scenario Outline: A note says something about the recording and stays with its version, trimmed
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "bam", "segments": [] }
      """
    And I remember the response field "id" as "word"
    And I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "bam" }
      """
    And I remember the response field "id" as "syllable"
    And I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "bam" }
      """
    And I remember the response field "id" as "sentence"
    And I PUT a "audio/mpeg" file to "<url>/audio" with the note "  less echo "
    Then the response status should be 200
    When I GET "/api/library/assets/<asset>/audio-versions"
    Then the response field "0.note" should equal "less echo"
    When I PUT a "audio/mpeg" file to "<url>/audio" with the note "   "
    And I GET "/api/library/assets/<asset>/audio-versions"
    Then the response field "0.note" should equal null
    When I PUT a "audio/mpeg" file to "<url>/audio" with a note of 501 characters
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    When I GET "/api/library/assets/<asset>/audio-versions"
    Then the response should be a list of 2 items

    Examples:
      | url                         | asset                                |
      | /api/words/{{word}}         | {{word}}                             |
      | /api/syllables/{{syllable}} | {{syllable}}                         |
      | /api/sentences/{{sentence}} | {{sentence}}                         |
      | /api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001 | 10000000-0000-4000-8000-000000000001 |

  Scenario: A note on the recording of a UI text is refused, as none is kept; a blank one is no note
    When I POST "/api/ui-texts/import" with:
      """
      { "strings": { "common.ok": "OK" } }
      """
    And I GET "/api/ui-texts?language=en"
    And I remember the response field "0.id" as "text"
    And I PUT a "audio/mpeg" file to "/api/ui-texts/{{text}}/audio" with the note "less echo"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    When I PUT a "audio/mpeg" file to "/api/ui-texts/{{text}}/audio" with the note "  "
    Then the response status should be 200

  Scenario: A token's note is on its draft, and on the version the draft becomes
    Given I am not signed in
    And I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" with the note "second take"
    Then the response status should be 202
    And the response field "note" should equal "second take"
    And I remember the response field "id" as "draft"
    Given I am not signed in
    And I am signed in as an editor
    When I POST "/api/library/media-drafts/{{draft}}/accept"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response field "0.note" should equal "second take"

  Scenario: A contributor hears the recordings but is not told who uploaded them; no credential gets neither
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Given I am signed in as a contributor
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response status should be 200
    And the response field "0.uploadedBy" should equal null
    And I remember the response field "0.id" as "version"
    When I GET the file "/api/library/audio-versions/{{version}}/file"
    Then the response status should be 200
    Given I am not signed in
    When I GET "/api/library/audio-versions/{{version}}/file"
    Then the response status should be 401

  Scenario: An old snapshot leads to the word's recording it pointed at, whatever happened to the word since
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "bam", "segments": [] }
      """
    And I remember the response field "id" as "word"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{word}}/audio"
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "en" }
      """
    And I remember the response field "id" as "snapshot"
    And I PUT a "audio/wav" file of 2000 bytes to "/api/words/{{word}}/audio"
    And I DELETE "/api/words/{{word}}"
    And I GET "/api/library/snapshots/{{snapshot}}/assets/{{word}}/audio-versions"
    Then the response status should be 200
    And the response field "versions" should be a list of 1 items
    And the response field "versions.0.version" should equal 1
    And the response field "versions.0.current" should equal false
    And the response field "versions.0.bytes" should equal 1000
    And I remember the response field "versions.0.id" as "version"
    When I GET the file "/api/library/audio-versions/{{version}}/file"
    Then the response status should be 200

  Scenario: An old snapshot leads to the recording of each sound of a letter; one without audio has none
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I POST "/api/library/snapshots" with:
      """
      { "languageCode": "en" }
      """
    And I remember the response field "id" as "snapshot"
    And I PUT a "audio/mpeg" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001"
    And I GET "/api/library/snapshots/{{snapshot}}/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response field "versions" should be a list of 1 items
    And the response field "versions.0.soundId" should equal "30000000-0000-4000-8000-000000000001"
    And the response field "versions.0.bytes" should equal 1000
    When I GET "/api/library/snapshots/{{snapshot}}/assets/10000000-0000-4000-8000-000000000002/audio-versions"
    Then the response status should be 200
    And the response field "versions" should be a list of 0 items
    And the response field "notKept" should equal []
    When I GET "/api/library/snapshots/{{snapshot}}/assets/99999999-0000-4000-8000-000000000001/audio-versions"
    Then the response status should be 404
    When I GET "/api/library/snapshots/en-2020-01-01.1/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response status should be 404

  Scenario Outline: Unknown and malformed ids
    When I GET "<url>"
    Then the response status should be <status>

    Examples:
      | url                                                                       | status |
      | /api/library/assets/99999999-0000-4000-8000-000000000001/audio-versions   | 404    |
      | /api/library/assets/nope/audio-versions                                   | 400    |
      | /api/library/audio-versions/99999999-0000-4000-8000-000000000001/file     | 404    |
      | /api/library/audio-versions/nope/file                                     | 400    |
