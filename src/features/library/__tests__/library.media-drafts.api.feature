Feature: A token's picture or recording is a draft, through the API (Git Issue #83, R-58)
  A grapheme picture, a grapheme sound's recording, or a word's, syllable's or sentence's recording sent with a bearer
  token is a media draft (202): the public URL keeps serving the asset's own file. A person signed in to the CMS with
  a session and an editor role accepts it (the public URL then serves it) or discards it. A token never removes a
  served file. The rules are in `library.media-drafts.service.feature`; this suite checks the HTTP wiring.

  Seed: grapheme "a" 10000000-…01 with sound 30000000-…01 and grapheme "b" 10000000-…02 with sound 30000000-…02, no
  seeded files.

  Background:
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    And I remember the response header "ETag" as "served"
    Given I am not signed in

  Scenario: A token's recording is a draft the apps are not served; the asset lists it (first: it was served at once)
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 202
    And the response field "status" should equal "pending"
    And the response field "field" should equal "audio"
    And the response field "soundId" should equal "30000000-0000-4000-8000-000000000001"
    And the response field "createdBy" should equal "editor@curiouslearning.org"
    And I remember the response field "id" as "draft"
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    Then the response header "ETag" should be the remembered "served"
    Given I am not signed in
    And I am signed in as an editor
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "mediaDrafts.0.id" should equal "{{draft}}"
    When I GET the file "/api/library/media-drafts/{{draft}}/file"
    Then the response status should be 200
    And the response body should be the uploaded bytes

  Scenario: An editor with a session accepts it: the public URL serves the draft's file; the audit entry names the draft and the asset
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I remember the response field "id" as "draft"
    Given I am not signed in
    And I am signed in as an editor
    When I POST "/api/library/media-drafts/{{draft}}/accept"
    Then the response status should be 200
    And the response field "status" should equal "accepted"
    And the response field "reviewedBy" should equal "editor@curiouslearning.org"
    And the audit log should hold one change "POST /api/library/media-drafts/{draftId}/accept" whose records include "{{draft}}", "10000000-0000-4000-8000-000000000001"
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    Then the response body should be the uploaded bytes
    And the response header "ETag" should differ from the remembered "served"
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "mediaDrafts" should be a list of 0 items
    When I POST "/api/library/media-drafts/{{draft}}/discard"
    Then the response status should be 409
    And the audit log should hold no change "POST /api/library/media-drafts/{draftId}/discard"

  Scenario: An editor discards a token's picture; the grapheme keeps its own; the audit entry names the draft and the grapheme
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PUT a "image/png" file of 500 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000002/image"
    Then the response status should be 202
    And I remember the response field "id" as "draft"
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000002/image" without credentials
    Then the response status should be 404
    Given I am not signed in
    And I am signed in as an editor
    When I POST "/api/library/media-drafts/{{draft}}/discard"
    Then the response status should be 200
    And the response field "status" should equal "discarded"
    And the audit log should hold one change "POST /api/library/media-drafts/{draftId}/discard" whose records include "{{draft}}", "10000000-0000-4000-8000-000000000002"
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000002/image" without credentials
    Then the response status should be 404

  Scenario: A token's word and syllable recordings are drafts; a person's stay live
    Given I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002"] }
      """
    And I remember the response field "id" as "word"
    And I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I remember the response field "id" as "syllable"
    And I PUT a "audio/ogg" file of 1500 bytes to "/api/words/{{word}}/audio"
    Then the response status should be 200
    Given I am not signed in
    And I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/words/{{word}}/audio"
    Then the response status should be 202
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/syllables/{{syllable}}/audio"
    Then the response status should be 202
    And the response field "assetType" should equal "syllable"
    When I GET the file "/api/public/syllables/{{syllable}}/audio" without credentials
    Then the response status should be 404

  Scenario Outline: A bearer token may not <action> a media draft, whoever owns it; a contributor may not either, but sees its file (FR-006)
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PUT a "image/png" file of 500 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    And I remember the response field "id" as "draft"
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/library/media-drafts/{{draft}}/<action>"
    Then the response status should be 403
    And the error message should mention "requires a signed-in session"
    Given I am not signed in
    And I am signed in as a contributor
    When I POST "/api/library/media-drafts/{{draft}}/<action>"
    Then the response status should be 403
    When I GET the file "/api/library/media-drafts/{{draft}}/file"
    Then the response status should be 200

    Examples:
      | action  |
      | accept  |
      | discard |

  Scenario: A token may not remove a served recording, nor delete a sound or grapheme that has one
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 403
    And the error message should mention "a person signed in to the CMS removes it"
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001"
    Then the response status should be 403
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001"
    Then the response status should be 403
    When I GET the file "/api/public/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio" without credentials
    Then the response header "ETag" should be the remembered "served"

  Scenario Outline: A token may not remove a <kind>'s served recording, nor delete the <kind> while it has one
    Given I am signed in as an editor
    When I POST "/api/<path>" with:
      """
      <body>
      """
    And I remember the response field "id" as "asset"
    And I PUT a "audio/ogg" file of 1500 bytes to "/api/<path>/{{asset}}/audio"
    Then the response status should be 200
    Given I am not signed in
    And I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I DELETE "/api/<path>/{{asset}}/audio"
    Then the response status should be 403
    And the error message should mention "a person signed in to the CMS removes it"
    When I DELETE "/api/<path>/{{asset}}"
    Then the response status should be 403
    When I GET the file "/api/public/<path>/{{asset}}/audio" without credentials
    Then the response status should be 200

    Examples:
      | kind     | path      | body                                                                                                                     |
      | word     | words     | { "languageCode": "en", "text": "ab", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002"] } |
      | syllable | syllables | { "languageCode": "en", "text": "ba" }                                                                                   |
      | sentence | sentences | { "languageCode": "en", "text": "The cat sat." }                                                                         |

  Scenario: The library lists count each item's waiting drafts and find the items that have one
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PUT a "image/png" file of 500 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    Then the response status should be 202
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    Then the response status should be 202
    Given I am not signed in
    And I am signed in as an editor
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002"] }
      """
    And I remember the response field "id" as "word"
    And I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I remember the response field "id" as "syllable"
    And I POST "/api/sentences" with:
      """
      { "languageCode": "en", "text": "The cat sat." }
      """
    And I remember the response field "id" as "sentence"
    Given I am not signed in
    And I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PUT a "audio/mpeg" file of 2000 bytes to "/api/words/{{word}}/audio"
    And I PUT a "audio/mpeg" file of 2000 bytes to "/api/syllables/{{syllable}}/audio"
    And I PUT a "audio/mpeg" file of 2000 bytes to "/api/sentences/{{sentence}}/audio"
    Then the response status should be 202
    Given I am not signed in
    And I am signed in as a contributor
    When I GET "/api/library/assets?language=en&type=grapheme&mediaDrafts=pending"
    Then the response field "total" should equal 1
    And the response field "items.0.id" should equal "10000000-0000-4000-8000-000000000001"
    And the response field "items.0.pendingMediaDrafts" should equal 2
    When I GET "/api/library/assets?language=en&type=grapheme&mediaDrafts=none&q=b"
    Then the response field "items.0.pendingMediaDrafts" should equal 0
    And the response body should not contain "10000000-0000-4000-8000-000000000001"
    When I GET "/api/library/assets?language=en&type=word&mediaDrafts=pending"
    Then the response field "total" should equal 1
    And the response field "items.0.id" should equal "{{word}}"
    And the response field "items.0.pendingMediaDrafts" should equal 1
    When I GET "/api/library/assets?language=en&type=syllable&mediaDrafts=pending"
    Then the response field "items.0.id" should equal "{{syllable}}"
    When I GET "/api/library/assets?language=en&type=sentence&mediaDrafts=pending"
    Then the response field "items.0.id" should equal "{{sentence}}"
    When I GET "/api/library/assets?language=en&type=phoneme&mediaDrafts=pending"
    Then the response field "total" should equal 0
    When I GET "/api/library/assets?language=en&type=word&mediaDrafts=waiting"
    Then the response status should be 400

  Scenario: Unknown and malformed draft ids
    Given I am signed in as an editor
    When I POST "/api/library/media-drafts/00000000-0000-4000-8000-0000000000ff/accept"
    Then the response status should be 404
    When I POST "/api/library/media-drafts/not-a-uuid/accept"
    Then the response status should be 400
    When I GET the file "/api/library/media-drafts/00000000-0000-4000-8000-0000000000ff/file"
    Then the response status should be 404
