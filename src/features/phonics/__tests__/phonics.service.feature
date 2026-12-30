Feature: Phonics service
  Rules of the phonics inventory, independent of HTTP, with a fake clock and id generator.

  Background:
    Given the clock reads "2026-10-20T09:00:00.000Z"
    And new ids are "aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002", "aaaaaaaa-0000-4000-8000-000000000003"

  Scenario: A new phoneme gets the generated id and the clock's time
    When I create the phoneme "/k/" in "en"
    Then the result should match { "id": "aaaaaaaa-0000-4000-8000-000000000001", "label": "/k/", "ipa": null }
    And the stored phoneme "/k/" in "en" should have been created and updated at "2026-10-20T09:00:00.000Z"

  Scenario: A phoneme for an unknown language is refused before anything is stored
    When I try to create the phoneme "/k/" in "xx"
    Then a "ValidationError" should be raised
    And "xx" should have 0 phonemes

  Scenario: An empty phoneme patch changes nothing, not even the update time
    When I update the phoneme "a" in "en" with nothing
    Then the stored phoneme "a" in "en" should have been created and updated at "2026-10-13T00:00:00.000Z"

  Scenario Outline: Declared upload types are normalised before they are accepted
    Then a "<declared>" <kind> upload should be stored as "<stored>" with the extension "<ext>"

    Examples:
      | declared                 | kind  | stored     | ext  |
      | image/png                | image | image/png  | png  |
      | IMAGE/JPEG               | image | image/jpeg | jpg  |
      | image/webp               | image | image/webp | webp |
      | audio/mpeg               | audio | audio/mpeg | mp3  |
      | audio/mp3                | audio | audio/mpeg | mp3  |
      | audio/x-wav              | audio | audio/wav  | wav  |
      | audio/wave               | audio | audio/wav  | wav  |
      | audio/vnd.wave           | audio | audio/wav  | wav  |
      | audio/ogg; codecs=vorbis | audio | audio/ogg  | ogg  |
      | video/webm               | audio | audio/webm | webm |

  Scenario Outline: Other declared types are refused
    Then a "<declared>" <kind> upload should be refused

    Examples:
      | declared   | kind  |
      | video/webm | image |
      | image/gif  | image |
      | audio/mp4  | audio |
      |            | audio |

  Scenario: A picture's file key follows the contract
    Then the image key of grapheme "g1" as "png" should be "graphemes/g1/image.png"

  Scenario: A grapheme's update time follows its image, never its sounds
    When at "2026-10-20T10:00:00.000Z" an image is uploaded for the grapheme "c"
    Then the grapheme "c" should have been updated at "2026-10-20T10:00:00.000Z"
    When at "2026-10-20T11:00:00.000Z" the image of the grapheme "c" is removed
    Then the grapheme "c" should have been updated at "2026-10-20T11:00:00.000Z"
    When at "2026-10-20T12:00:00.000Z" the sounds of the grapheme "c" are changed in every way
    Then the grapheme "c" should have been updated at "2026-10-20T11:00:00.000Z"

  Scenario: Audio links are built from the base the caller passes, only for sounds and words with audio
    When I read the grapheme "c" with the base "https://cms-api.example.org"
    Then the result field "sounds.0.publicAudioUrl" should equal null
    When audio is uploaded for the first sound of the grapheme "c" with the base "https://cms-api.example.org"
    Then the result field "publicAudioUrl" should equal "https://cms-api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    When I create the word "ca" from the first sounds of "c" and "a" with the base "http://api.test"
    Then the result field "publicAudioUrl" should equal null
    And the result field "segments.0.sound.publicAudioUrl" should equal "http://api.test/api/public/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    And the result field "segments.1.sound.publicAudioUrl" should equal null
    When audio is uploaded for the word "ca" with the base "http://api.test"
    Then the result field "publicAudioUrl" should equal "http://api.test/api/public/words/aaaaaaaa-0000-4000-8000-000000000001/audio"

  # ── Public projections for resolved content documents (spec 017, contract §6.1–§6.3) ────────────────────────────
  # Seed: grapheme "c" 10000000-…03 with its sound 30000000-…03 (phoneme "c"), "a" …01 / …01 and "t" …20 / …20.

  Scenario: A grapheme projects to its text, image URL and sounds in sort order, nothing else
    Given the phoneme "c" in "en" is relabelled "/k/" with the IPA "k"
    And the grapheme "c" has an image and its sound has audio
    And the grapheme "c" has a second sound "/s/" with the sort order 1
    When I project the references [{"type":"grapheme","id":"10000000-0000-4000-8000-000000000003"}] in "en" with the base "https://api.example.org"
    Then the projection of "grapheme:10000000-0000-4000-8000-000000000003" should be exactly:
      """
      { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003", "text": "c",
        "imageUrl": "https://api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000003/image",
        "sounds": [
          { "id": "30000000-0000-4000-8000-000000000003", "phoneme": { "label": "/k/", "ipa": "k" },
            "audioUrl": "https://api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio" },
          { "id": "aaaaaaaa-0000-4000-8000-000000000002", "phoneme": { "label": "/s/", "ipa": null }, "audioUrl": null } ] }
      """

  Scenario: Without files the URLs are null; a sound names its grapheme; a word lists its segments in word order
    Given new ids are "aaaaaaaa-0000-4000-8000-000000000001"
    And the word "cat" made of the sounds of "c", "a" and "t"
    When I project the references [{"type":"grapheme","id":"10000000-0000-4000-8000-000000000001"},{"type":"sound","id":"30000000-0000-4000-8000-000000000003"},{"type":"word","id":"aaaaaaaa-0000-4000-8000-000000000001"}] in "en" with the base "https://api.example.org"
    Then the projection of "grapheme:10000000-0000-4000-8000-000000000001" should be exactly:
      """
      { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001", "text": "a", "imageUrl": null,
        "sounds": [{ "id": "30000000-0000-4000-8000-000000000001", "phoneme": { "label": "a", "ipa": null }, "audioUrl": null }] }
      """
    And the projection of "sound:30000000-0000-4000-8000-000000000003" should be exactly:
      """
      { "type": "sound", "id": "30000000-0000-4000-8000-000000000003", "phoneme": { "label": "c", "ipa": null }, "audioUrl": null,
        "grapheme": { "id": "10000000-0000-4000-8000-000000000003", "text": "c" } }
      """
    And the projection of "word:aaaaaaaa-0000-4000-8000-000000000001" should be exactly:
      """
      { "type": "word", "id": "aaaaaaaa-0000-4000-8000-000000000001", "text": "cat", "audioUrl": null, "segments": [
        { "grapheme": { "id": "10000000-0000-4000-8000-000000000003", "text": "c" }, "sound": { "id": "30000000-0000-4000-8000-000000000003", "phoneme": { "label": "c", "ipa": null }, "audioUrl": null } },
        { "grapheme": { "id": "10000000-0000-4000-8000-000000000001", "text": "a" }, "sound": { "id": "30000000-0000-4000-8000-000000000001", "phoneme": { "label": "a", "ipa": null }, "audioUrl": null } },
        { "grapheme": { "id": "10000000-0000-4000-8000-000000000020", "text": "t" }, "sound": { "id": "30000000-0000-4000-8000-000000000020", "phoneme": { "label": "t", "ipa": null }, "audioUrl": null } } ] }
      """

  Scenario: A word's audio URL; an empty base gives origin-relative URLs
    Given new ids are "aaaaaaaa-0000-4000-8000-000000000001"
    And the word "at" made of the sounds of "a" and "t"
    And the word "at" has audio
    When I project the references [{"type":"word","id":"aaaaaaaa-0000-4000-8000-000000000001"}] in "en" with the base ""
    Then the projection field "word:aaaaaaaa-0000-4000-8000-000000000001" "audioUrl" should equal "/api/public/words/aaaaaaaa-0000-4000-8000-000000000001/audio"

  Scenario: Unknown targets are not-found (also a grapheme id given as a sound); another language's are wrong-language
    Given new ids are "aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002", "aaaaaaaa-0000-4000-8000-000000000003", "aaaaaaaa-0000-4000-8000-000000000004"
    And the French grapheme "é" with a sound, and the French word "é" made of it
    When I project the references [{"type":"grapheme","id":"10000000-0000-4000-8000-0000000000ff"},{"type":"word","id":"40000000-0000-4000-8000-0000000000ff"},{"type":"sound","id":"10000000-0000-4000-8000-000000000001"},{"type":"grapheme","id":"aaaaaaaa-0000-4000-8000-000000000001"},{"type":"sound","id":"aaaaaaaa-0000-4000-8000-000000000003"},{"type":"word","id":"aaaaaaaa-0000-4000-8000-000000000004"}] in "en" with the base ""
    Then the projections should be:
      | reference                                     | outcome        |
      | grapheme:10000000-0000-4000-8000-0000000000ff | not-found      |
      | word:40000000-0000-4000-8000-0000000000ff     | not-found      |
      | sound:10000000-0000-4000-8000-000000000001    | not-found      |
      | grapheme:aaaaaaaa-0000-4000-8000-000000000001 | wrong-language |
      | sound:aaaaaaaa-0000-4000-8000-000000000003    | wrong-language |
      | word:aaaaaaaa-0000-4000-8000-000000000004     | wrong-language |

  Scenario: A language's lists are read once, whatever the number of references
    Given new ids are "aaaaaaaa-0000-4000-8000-000000000001"
    And the word "cat" made of the sounds of "c", "a" and "t"
    And the repository reads are counted
    When I project the references [{"type":"grapheme","id":"10000000-0000-4000-8000-000000000001"},{"type":"grapheme","id":"10000000-0000-4000-8000-000000000002"},{"type":"sound","id":"30000000-0000-4000-8000-000000000003"},{"type":"word","id":"aaaaaaaa-0000-4000-8000-000000000001"},{"type":"grapheme","id":"10000000-0000-4000-8000-000000000001"}] in "en" with the base ""
    Then each list of "en" should have been read once and nothing looked up one by one

  Scenario: Missing references are looked up together, however many there are (Git Issue #57)
    Given new ids are "aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002", "aaaaaaaa-0000-4000-8000-000000000003", "aaaaaaaa-0000-4000-8000-000000000004"
    And the French grapheme "é" with a sound, and the French word "é" made of it
    And the repository reads are counted
    When I project the references [{"type":"grapheme","id":"10000000-0000-4000-8000-0000000000ff"},{"type":"word","id":"40000000-0000-4000-8000-0000000000ff"},{"type":"grapheme","id":"aaaaaaaa-0000-4000-8000-000000000001"},{"type":"sound","id":"aaaaaaaa-0000-4000-8000-000000000003"}] in "en" with the base ""
    Then the missing references should have been looked up once, together

  Scenario: The repository's atomic reference guard maps to REFERENCED (spec 017, contract §8.5; spec 019 R6a)
    Given the apps feature says the grapheme "c" is referenced
    When I try to delete the grapheme "c"
    Then a "ReferencedError" should be raised
    And the grapheme "c" should still exist
    When I try to delete the sound of the grapheme "c"
    Then a "ReferencedError" should be raised
