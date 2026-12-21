Feature: Loading the inputs of language app lists (spec 029, CLT-206)
  loadLanguageAppsInputs reads packs, engines, books and overrides through the repositories and writes nothing; the
  builder is one load, one read of the published language manifests and one assemble (#124: always from the
  manifests). Runs on the seeded mock repositories, each language with an empty language manifest.

  Background:
    Given the seeded mock repositories

  Scenario: Loading one language reads its language packs and overrides, and every engine and book pack
    When the inputs of "en" are loaded
    Then the language packs should all be in "en"
    And the overrides should be "en/crwp:the-cat, en/ftm"
    And every engine pack, book pack, engine and book should be there

  Scenario: Loading several languages, or every language
    When the inputs of "en, sw" are loaded
    Then the language packs should all be in "en, sw"
    And the overrides should be "en/crwp:the-cat, en/ftm"
    When the inputs of every language are loaded
    Then the language packs should all be in "en, es, fr, sw"
    And the overrides should be "en/crwp:the-cat, en/ftm, es/crwp:old-book, haitian-creole/ftm"

  Scenario: Building writes nothing, and equals load then assemble with the language manifest (AC14; #124)
    When the list of "en" is built
    Then it should equal assembling the loaded inputs of "en" with its language manifest
    And the repositories should hold what they held before
    And the override "es/crwp:old-book" should still be stored

  Scenario: Building reads no override rows (#124: nothing writes them, the lists do not use them)
    Given the override reads are counted
    When the list of "en" is built
    Then the override rows should have been read 0 times

  Scenario: Building several languages loads the inputs and the manifests once (spec 032, the publish snapshot)
    Given the content-item reads are counted
    When the lists of "es, en" are built together
    Then the content items should have been read 3 times
    And the language manifests should have been read once
    And the lists should be for "es, en", each equal to building it alone
