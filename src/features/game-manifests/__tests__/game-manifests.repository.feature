Feature: Manifests repository contract (#121)
  Every GameManifestsRepository implementation (the mock and Postgres) behaves the same. Each scenario starts from the
  manifests and games it lists (the mock is built from them; Postgres gets them inserted into a fresh database).

  Background:
    Given a manifests repository holding:
      | id   | purpose  | langCode | name       |
      | m-sw | language | sw       | Swahili    |
      | m-s2 | study    | sw       | b study    |
      | m-s1 | pilot    | sw       | A pilot    |
      | m-en | language | en       | English    |
      | m-e2 | other    | en       | A pilot    |
      | m-e3 | study    | en       | A pilot    |
    And the manifest "m-sw" holding the games "ftm, crwp:the-cat, crwp:the-dog"
    And the manifest "m-en" holding the games "ftm"

  Scenario: Manifests are listed by language, the language manifest first, then name, then insertion order
    Then all manifests should be "m-en, m-e2, m-e3, m-sw, m-s1, m-s2"
    And the manifests of the language "sw" should be "m-sw, m-s1, m-s2"
    And the manifests of the purpose "study" should be "m-e3, m-s2"
    And the manifests of the language "sw" and the purpose "study" should be "m-s2"
    And the manifests of the language "zz" should be ""

  Scenario: A manifest is found by id, and a language manifest by its language
    Then the manifest "m-s1" should have the purpose "pilot", the language "sw", the name "A pilot" and the version 1
    And finding the manifest "nope" should give nothing
    And the language manifest of "sw" should be "m-sw"
    And the language manifest of "fr" should be nothing

  Scenario: Games are found by manifest, then position, with every column as stored
    Then the games of "m-sw, m-en" should be "m-en/ftm@1, m-sw/ftm@1, m-sw/crwp:the-cat@2, m-sw/crwp:the-dog@3"
    And the games of "" should be ""
    And the game "m-sw/crwp:the-cat" should have the book "the-cat", the pins "e-1, c-1, l-1", no title, on

  Scenario: A new manifest is stored with its games
    When I insert the manifest "m-fr" of purpose "language" for "fr" holding the games "ftm"
    Then the insert should give the manifest "m-fr" with 1 game
    And the games of "m-fr" should be "m-fr/ftm@1"
    And the language manifest of "fr" should be "m-fr"

  Scenario: A language has one language manifest; other manifests are not limited
    When I insert the manifest "m-x" of purpose "language" for "sw" holding the games "ftm"
    Then the insert should say "language-taken"
    And finding the manifest "m-x" should give nothing
    And the games of "m-x" should be ""
    When I insert the manifest "m-y" of purpose "study" for "sw" holding the games ""
    Then the insert should give the manifest "m-y" with 0 games
    When I insert the manifest "m-y" of purpose "study" for "en" holding the games ""
    Then the insert should say "id-taken"

  Scenario: A manifest lists each game once: two games with one key are refused on insert and write (#121 review)
    When I insert the manifest "m-z" of purpose "study" for "sw" holding the games "ftm, ftm"
    Then the insert should have failed with "Manifest "m-z" lists the game "ftm" more than once"
    And finding the manifest "m-z" should give nothing
    When I insert the manifest "m-fr" of purpose "language" for "fr" holding the games "ftm, crwp:the-cat, crwp:the-cat"
    Then the insert should have failed with "Manifest "m-fr" lists the game "crwp:the-cat" more than once"
    And the language manifest of "fr" should be nothing
    When I write "m-sw" as version 2 by "editor@example.org" holding the games "ftm, crwp:the-cat, ftm"
    Then the write should have failed with "Manifest "m-sw" lists the game "ftm" more than once"
    And the manifest "m-sw" should have the version 1, updated by "system"
    And the games of "m-sw" should be "m-sw/ftm@1, m-sw/crwp:the-cat@2, m-sw/crwp:the-dog@3"

  Scenario: A write stores the new version and replaces the games
    When I write "m-sw" as version 2 by "editor@example.org" holding the games "crwp:the-dog, ftm"
    Then the write should give version 2 with the games "crwp:the-dog@1, ftm@2"
    And the manifest "m-sw" should have the version 2, updated by "editor@example.org"
    And the games of "m-sw" should be "m-sw/crwp:the-dog@1, m-sw/ftm@2"
    And the games of "m-en" should be "m-en/ftm@1"

  Scenario: A write keeps the manifest's id and language
    When I write "m-sw" with the id "m-other" and the language "en"
    Then the manifest "m-sw" should have the purpose "language", the language "sw", the name "Swahili" and the version 2
    And finding the manifest "m-other" should give nothing

  Scenario: A write that returns nothing changes nothing; a write of an unknown manifest gives nothing
    When I write "m-sw" returning nothing
    Then the write should give version 1 with the games "ftm@1, crwp:the-cat@2, crwp:the-dog@3"
    When I write "nope" as version 2 by "editor@example.org" holding the games ""
    Then the write should give nothing

  Scenario: A failing write stores nothing
    When I write "m-sw" and the write fails after changing the games
    Then the write should have failed with "refused"
    And the manifest "m-sw" should have the version 1, updated by "system"
    And the games of "m-sw" should be "m-sw/ftm@1, m-sw/crwp:the-cat@2, m-sw/crwp:the-dog@3"

  Scenario: Two writes at once both apply, one after the other
    When two writes of "m-sw" each add one game at once
    Then the manifest "m-sw" should have the version 3, updated by "editor@example.org"
    And the manifest "m-sw" should hold 5 games

  Scenario: Removing a manifest takes its games; a check can refuse it
    When I remove "m-sw" with a check that refuses
    Then the removal should have failed with "refused"
    And the language manifest of "sw" should be "m-sw"
    When I remove "m-sw"
    Then the removal should say true
    And finding the manifest "m-sw" should give nothing
    And the games of "m-sw" should be ""
    When I remove "m-sw"
    Then the removal should say false

  Scenario: Deleting a language's manifests leaves the other languages
    When I delete the manifests of "sw"
    Then 3 manifests should have been deleted
    And all manifests should be "m-en, m-e2, m-e3"
    And the games of "m-sw" should be ""
    And the games of "m-en" should be "m-en/ftm@1"

  Scenario: Returned rows are copies
    When I change the name of a returned "m-sw" and the title of its first returned game
    Then the manifest "m-sw" should have the purpose "language", the language "sw", the name "Swahili" and the version 1
    And the game "m-sw/ftm" should have the book "", the pins "e-1, -, l-1", no title, on

  Scenario: A start-up step is recorded once (T042)
    Then the step "refresh" should not be done
    When I record the step "refresh"
    And I record the step "refresh"
    Then the step "refresh" should be done
    And the step "other" should not be done

  Scenario: The state is stored, written and filtered (#122)
    Given a manifests repository holding:
      | id   | purpose  | langCode | name    | state       |
      | m-sw | language | sw       | Swahili | production  |
      | m-s1 | study    | sw       | A study | development |
      | m-s2 | pilot    | sw       | B pilot | qa          |
      | m-en | language | en       | English | development |
    Then the manifests in the state "qa" should be "m-s2"
    And the manifests of the language "sw" in the state "development" should be "m-s1"
    When I write the state of "m-s1" as "qa"
    Then the manifest "m-s1" should be in the state "qa"
    And the manifests in the state "qa" should be "m-s1, m-s2"
    And the manifests in the state "production" should be "m-sw"
