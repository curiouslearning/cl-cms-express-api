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
