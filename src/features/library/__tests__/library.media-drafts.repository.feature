Feature: Media draft repository (Git Issue #83)
  A picture or recording a token wrote is a media draft, in its own table: one pending draft per slot (asset, field
  and, for a grapheme's recording, sound); a newer one supersedes it in the same write. A person's decision marks a
  pending draft accepted or discarded inside a unit of work, so it commits or rolls back with the rest of the unit.
  Mock and Postgres implementations both pass these scenarios.

  Background:
    Given an empty media draft repository

  Scenario: A draft is stored pending, found, and listed with its asset's pending drafts
    When a token's "audio" draft "d1" of the word "w1" is stored by "ai@example.org"
    Then the draft "d1" should be "pending", created by "ai@example.org", not reviewed
    And the pending drafts of "w1" should be "d1"
    And "w2" should have no pending draft

  Scenario: A newer draft of the same slot supersedes the earlier one; another slot is untouched
    Given a token's "audio" draft "d1" of the sound "s1" of the grapheme "g1" is stored by "ai@example.org"
    And a token's "audio" draft "d2" of the sound "s2" of the grapheme "g1" is stored by "ai@example.org"
    And a token's "image" draft "d3" of the grapheme "g1" is stored by "ai@example.org"
    When a token's "audio" draft "d4" of the sound "s1" of the grapheme "g1" is stored by "ai@example.org"
    Then the insert should report "d1" as superseded
    And the draft "d1" should be "superseded", created by "ai@example.org", not reviewed
    And the pending drafts of "g1" should be "d4, d3, d2"

  Scenario: A review in a unit marks the draft with who and when; a draft that is not pending is refused
    Given a token's "image" draft "d1" of the grapheme "g1" is stored by "ai@example.org"
    When "ed@example.org" marks the draft "d1" "accepted" at "2026-12-22T10:00:00.000Z" in a unit
    Then the draft "d1" should be "accepted", reviewed by "ed@example.org" at "2026-12-22T10:00:00.000Z"
    When "ed@example.org" marks the draft "d1" "discarded" at "2026-12-22T11:00:00.000Z" in a unit
    Then the review should be refused as not pending
    And the draft "d1" should be "accepted", reviewed by "ed@example.org" at "2026-12-22T10:00:00.000Z"

  Scenario: A unit that fails after the review undoes it
    Given a token's "audio" draft "d1" of the word "w1" is stored by "ai@example.org"
    When "ed@example.org" marks the draft "d1" "discarded" in a unit that then fails
    Then the draft "d1" should be "pending", created by "ai@example.org", not reviewed

  Scenario: A unit that fails after the insert undoes it, and the draft it superseded is pending again (Git Issue #39)
    Given a token's "audio" draft "d1" of the word "w1" is stored by "ai@example.org"
    When a token's "audio" draft "d2" of the word "w1" is stored by "ai@example.org" in a unit that then fails
    Then the pending drafts of "w1" should be "d1"

  Scenario: Deleting an asset's drafts, or only one sound's
    Given a token's "audio" draft "d1" of the sound "s1" of the grapheme "g1" is stored by "ai@example.org"
    And a token's "audio" draft "d2" of the sound "s2" of the grapheme "g1" is stored by "ai@example.org"
    And a token's "audio" draft "d3" of the word "w1" is stored by "ai@example.org"
    When the drafts of the sound "s1" of "g1" are deleted
    Then the deleted drafts should be "d1"
    And the pending drafts of "g1" should be "d2"
    When the drafts of "g1" are deleted
    Then the deleted drafts should be "d2"
    And the pending drafts of "g1, w1" should be "d3"

  Scenario: The pending drafts of a language are counted per asset in one read
    Given a token's "audio" draft "d1" of the sound "s1" of the grapheme "g1" is stored by "ai@example.org"
    And a token's "image" draft "d2" of the grapheme "g1" is stored by "ai@example.org"
    And a token's "audio" draft "d3" of the word "w1" is stored by "ai@example.org"
    And a token's "audio" draft "d4" of the sound "s1" of the grapheme "g1" is stored by "ai@example.org"
    And a token's "audio" draft "d5" of the word "w9" in "fr" is stored by "ai@example.org"
    And "ed@example.org" marks the draft "d3" "accepted" at "2026-12-22T10:00:00.000Z" in a unit
    Then the pending draft counts of "en" should be "g1: 2"
    And the pending draft counts of "fr" should be "w9: 1"
    And the pending draft counts of "de" should be ""

  Scenario: An accepted draft is found by its file; a pending or a discarded one is not (Git Issue #39)
    Given a token's "audio" draft "d1" of the word "w1" is stored by "ai@example.org"
    And a token's "audio" draft "d2" of the word "w2" is stored by "ai@example.org"
    And a token's "audio" draft "d3" of the word "w3" is stored by "ai@example.org"
    When "ed@example.org" marks the draft "d1" "accepted" at "2026-12-22T10:00:00.000Z" in a unit
    And "ed@example.org" marks the draft "d2" "discarded" at "2026-12-22T10:00:00.000Z" in a unit
    Then the accepted draft of the files "words/w1/drafts/d1.bin, words/w2/drafts/d2.bin, words/w3/drafts/d3.bin, none.bin" should be "d1, -, -, -"
