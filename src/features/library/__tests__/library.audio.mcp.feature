Feature: library_set_audio and library_remove_audio (spec 021, T022)
  Audio is sent as base64 and checked as an upload to REST is: accepted type, at most 5 MB decoded, not empty, bytes that
  match the type. A word, syllable or sentence holds one audio file; a grapheme holds it on a sound; a phoneme has none.
  Seed: English graphemes a-z (10000000-...NN) each with one sound (30000000-...NN); "c" is 03, "a" is 01, "t" is 20.

  Background:
    Given a base64 "mpeg" payload remembered as "mp3"
    And a base64 "mpeg" payload of 128 bytes remembered as "mp3b"
    And a base64 "wav" payload remembered as "wav"

  @tool:library_set_audio
  Scenario: A token's recording is a draft: the word is not served it until a person accepts it (Git Issue #83)
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    And I remember the result field "id" as "cat"
    When I call the tool "library_set_audio" with {"id":"{{cat}}","mimeType":"audio/mpeg","dataBase64":"{{mp3}}","note":" first take "}
    Then the result is not an error
    And the result "mediaDrafts.0.note" equals "first take"
    And the result "audioState" equals "missing"
    And the result "audioUrl" is a null
    And the result "mediaDrafts" has 1 item
    And the result "mediaDrafts.0.status" equals "pending"
    And the result "mediaDrafts.0.field" equals "audio"

  @tool:library_set_audio
  Scenario: A newer recording supersedes the draft; once a person accepts it, the word has it and the fingerprint follows
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    And I remember the result field "id" as "cat"
    And I call the tool "library_create_snapshot" with {"language":"en"}
    When I call the tool "library_set_audio" with {"id":"{{cat}}","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is not an error
    And the result "type" equals "word"
    When I call the tool "library_set_audio" with {"key":"en.word.cat","mimeType":"audio/mpeg","dataBase64":"{{mp3b}}"}
    Then the result "mediaDrafts" has 1 item
    And I remember the result field "mediaDrafts.0.id" as "draft"
    When I call the tool "library_create_snapshot" with {"language":"en"}
    Then the result "unchanged" equals true
    Given an admin sends POST "/api/library/media-drafts/{{draft}}/accept" with {}
    When I call the tool "library_get_asset" with {"id":"{{cat}}"}
    Then the result "audioState" equals "linked"
    And the result "audioUrl" starts with "https://api.example.org/"
    And the result "mediaDrafts" has 0 items
    When I call the tool "library_create_snapshot" with {"language":"en"}
    Then the result "unchanged" equals false

  @tool:library_set_audio
  Scenario Outline: Audio is set on a syllable and a sentence, named by key or by id, as a draft
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"<type>","language":"en","text":"<text>"}
    And I remember the result field "id" as "asset"
    When I call the tool "library_set_audio" with {"key":"en.<type>.<slug>","mimeType":"audio/wav","dataBase64":"{{wav}}"}
    Then the result "audioState" equals "missing"
    And the result "mediaDrafts.0.assetType" equals "<type>"
    When I call the tool "library_get_asset" with {"id":"{{asset}}"}
    Then the result "mediaDrafts.0.contentType" equals "audio/wav"

    Examples:
      | type     | text      | slug      |
      | syllable | ba        | ba        |
      | sentence | the end   | the-end   |

  @tool:library_set_audio
  Scenario: Audio on a grapheme belongs to one of its sounds
    Given an "edit" token owned by a "user"
    When I call the tool "library_set_audio" with {"key":"en.grapheme.c","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is an error "VALIDATION"
    And the error message should include "soundId"
    When I call the tool "library_set_audio" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000003","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is not an error
    And the result "detail.sounds.0.hasAudio" equals false
    And the result "mediaDrafts.0.soundId" equals "30000000-0000-4000-8000-000000000003"
    When I call the tool "library_remove_audio" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000003"}
    Then the result "removed" equals true

  @tool:library_remove_audio
  Scenario: A token may not remove a recording the apps are served, nor delete the sound or the grapheme holding it (Git Issue #83)
    Given an admin uploads an MPEG audio file to "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    And an "edit" token owned by a "user"
    When I call the tool "library_remove_audio" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000003"}
    Then the result is an error "FORBIDDEN"
    And the error message should include "a person signed in to the CMS removes it"
    When I call the tool "library_remove_grapheme_sound" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000003"}
    Then the result is an error "FORBIDDEN"
    When I call the tool "library_delete_asset" with {"key":"en.grapheme.c"}
    Then the result is an error "FORBIDDEN"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.c"}
    Then the result "detail.sounds.0.hasAudio" equals true

  @tool:library_set_audio
  Scenario: A sound of another grapheme is NOT_FOUND; a phoneme and a word with a soundId are VALIDATION
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    When I call the tool "library_set_audio" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000001","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_set_audio" with {"key":"en.phoneme.c","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is an error "VALIDATION"
    And the error message should include "phoneme"
    When I call the tool "library_set_audio" with {"key":"en.word.cat","soundId":"30000000-0000-4000-8000-000000000003","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_set_audio" with {"mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_set_audio" with {"id":"10000000-0000-4000-8000-000000000003","key":"en.grapheme.c","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is an error "VALIDATION"

  @tool:library_set_audio
  Scenario Outline: A payload REST would refuse is refused and nothing is stored
    Given a base64 "mpeg" payload of 5242881 bytes remembered as "big"
    And a base64 "text" payload remembered as "notaudio"
    And an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    And I remember the result field "id" as "ba"
    When I call the tool "library_set_audio" with {"id":"{{ba}}","mimeType":"<mime>","dataBase64":"<data>"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_asset" with {"id":"{{ba}}"}
    Then the result "audioState" equals "missing"

    Examples:
      | case                         | mime        | data           |
      | over 5 MB decoded            | audio/mpeg  | {{big}}        |
      | invalid base64               | audio/mpeg  | not base64 !!  |
      | empty file                   | audio/mpeg  |                |
      | not an audio type            | image/png   | {{mp3}}        |
      | MPEG label on WAV bytes      | audio/mpeg  | {{wav}}        |
      | text bytes labelled as mpeg  | audio/mpeg  | {{notaudio}}   |

  @tool:library_set_audio
  Scenario: The temporary file is removed after a success and after a failure
    Given the upload temp folder is watched
    And an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    When I call the tool "library_set_audio" with {"key":"en.syllable.ba","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is not an error
    And the upload temp folder is empty
    When I call the tool "library_set_audio" with {"key":"en.syllable.ba","mimeType":"audio/mpeg","dataBase64":"{{wav}}"}
    Then the result is an error "VALIDATION"
    And the upload temp folder is empty

  @tool:library_remove_audio
  Scenario: Removing a word's recording when only a token's draft exists is harmless; other types and unknown keys are refused
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    And I call the tool "library_set_audio" with {"key":"en.word.cat","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    When I call the tool "library_remove_audio" with {"key":"en.word.cat"}
    Then the result "removed" equals true
    When I call the tool "library_get_asset" with {"key":"en.word.cat"}
    Then the result "audioState" equals "missing"
    When I call the tool "library_remove_audio" with {"key":"en.word.cat"}
    Then the result "removed" equals true
    When I call the tool "library_remove_audio" with {"key":"en.grapheme.c"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_remove_audio" with {"key":"en.phoneme.c"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_remove_audio" with {"key":"en.word.nothing"}
    Then the result is an error "NOT_FOUND"

  @tool:library_remove_audio
  Scenario: Both tools are annotated as the catalogue says and hidden from an upload token
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "library_set_audio,library_remove_audio"
    When I call the tool "library_set_audio" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000003","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is an error "FORBIDDEN"
    When I call the tool "library_remove_audio" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000003"}
    Then the result is an error "FORBIDDEN"

  @tool:library_set_audio
  Scenario: Setting and removing audio are logged as writes
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    And I remember the result field "id" as "ba"
    When I call the tool "library_set_audio" with {"id":"{{ba}}","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    And I call the tool "library_remove_audio" with {"id":"{{ba}}"}
    Then the app should have logged 3 "mcp tool write" lines touching "{{ba}}"
    And no log line should contain "{{mp3}}"

  @tool:library_set_audio
  Scenario: Every tool shows a word's audio at the one authenticated URL, never a public one
    Given an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"word","language":"en","text":"cat","segments":["c","a","t"]}
    And I remember the result field "id" as "cat"
    And an admin uploads an MPEG audio file to "/api/words/{{cat}}/audio"
    When I call the tool "library_get_asset" with {"id":"{{cat}}"}
    Then the result "audioUrl" equals "https://api.example.org/api/words/{{cat}}/audio"
    When I call the tool "library_update_asset" with {"id":"{{cat}}","gloss":"a pet"}
    Then the result "audioUrl" equals "https://api.example.org/api/words/{{cat}}/audio"
    And the result "segments.0.sound.audioUrl" is a null

  @tool:library_set_audio
  Scenario: Every tool shows a grapheme sound's audio at the one authenticated URL, never a public one
    Given an admin uploads an MPEG audio file to "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    And an "edit" token owned by a "user"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.c"}
    Then the result "detail.sounds.0.audioUrl" equals "https://api.example.org/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    When I call the tool "library_update_asset" with {"key":"en.grapheme.c","notes":"hard c"}
    Then the result "sounds.0.audioUrl" equals "https://api.example.org/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    When I call the tool "library_update_grapheme_sound" with {"key":"en.grapheme.c","soundId":"30000000-0000-4000-8000-000000000003","sortOrder":4}
    Then the result "audioUrl" equals "https://api.example.org/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"

  @tool:library_set_audio
  Scenario: A note on the recording of a UI text is a VALIDATION error, as none is kept (Git Issue #39)
    Given an admin sends POST "/api/ui-texts/import" with {"strings":{"common.ok":"OK"}}
    And an "edit" token owned by a "user"
    When I call the tool "library_set_audio" with {"key":"en.ui_text.common-ok","mimeType":"audio/mpeg","dataBase64":"{{mp3}}","note":"less echo"}
    Then the result is an error "VALIDATION"
    And the error message should include "note"
