Feature: Feed the Monster seeder (npm run db:seed:ftm)
  Loads FTM English tiles (as graphemes, each with one phoneme and one sound) and spell words (with their tile
  sounds as segments), with their audio, on top of the base seed. Run against a small fixture copy of
  ftm_english.json: tiles a, c, t, sh, q, o (only q has no mp3); Word-level prompts "cat" (twice; once with spaces
  around its audio path) and "shot" (no mp3).

  Background:
    Given the base seed in a phonics repository and an empty object store
    And the FTM fixture folder

  Scenario: Every tile becomes a grapheme with one phoneme and one sound; a–z are reused
    When the FTM seeder runs
    Then the report should say 6 tiles: 1 grapheme, 1 phoneme and 1 sound created
    And the "en" grapheme count should be 27
    And the grapheme "sh" in "en" should have exactly one sound, of the phoneme "sh"
    And the grapheme "a" in "en" should still have the base id and one sound

  Scenario: Tile audio is attached to the tile's sound when the mp3 exists
    When the FTM seeder runs
    Then the sounds of "a", "c", "t", "sh" and "o" should have the audio of their mp3
    And the sound of "q" should have no audio
    And the report should say 5 sound audio files attached and list the missing "audios/q.mp3"

  Scenario: Spell words get their target tiles' sounds as segments, and their audio
    When the FTM seeder runs
    Then the "en" words should be "cat, shot"
    And the word "cat" should have the segments of "c, a, t"
    And the word "shot" should have the segments of "sh, o, t"
    And the word "cat" should have the audio of "cat.mp3"
    And the word "shot" should have no audio
    And the report should say 2 words created, 1 word audio attached, and list the missing "audios/shot.mp3"

  Scenario: A second run changes nothing
    When the FTM seeder runs
    And I remember the phonics data and the stored objects
    And the FTM seeder runs
    Then the phonics data and the stored objects should be as remembered
    And the report should say nothing was created or attached

  Scenario: What a developer changed is kept
    Given the sound of "a" already has its own audio
    And the word "cat" already exists without segments
    When the FTM seeder runs
    Then the sound of "a" should still have its own audio
    And the word "cat" should still have no segments
    And the word "cat" should have the audio of "cat.mp3"

  Scenario: A missing source folder is refused with a clear message
    Given the FTM source folder is "does/not/exist"
    When the FTM seeder runs and fails
    Then the failure should mention "FTM_SOURCE_DIR"
    And the "en" grapheme count should be 26

  Scenario: A folder without ftm_english.json is refused
    Given the FTM source folder has no ftm_english.json
    When the FTM seeder runs and fails
    Then the failure should mention "ftm_english.json"

  Scenario: English must exist first
    Given English does not exist
    When the FTM seeder runs and fails
    Then the failure should mention "npm run db:seed"
    And the "en" grapheme count should be 26

  Scenario: The source folder comes from FTM_SOURCE_DIR, with the POC folder as default
    Then the FTM source folder for an empty environment should be "../Curious-Learning-Deploy/bundled-content/engines/ftm/lang/english"
    And the FTM source folder for FTM_SOURCE_DIR "  /data/ftm  " should be "/data/ftm"
