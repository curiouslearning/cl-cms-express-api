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

  Scenario: File keys follow the contract
    Then the image key of grapheme "g1" as "png" should be "graphemes/g1/image.png"
    And the audio key of sound "s1" of grapheme "g1" as "mp3" should be "graphemes/g1/sounds/s1/audio.mp3"
    And the audio key of word "w1" as "webm" should be "words/w1/audio.webm"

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
