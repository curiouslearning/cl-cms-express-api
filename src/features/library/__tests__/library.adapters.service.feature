Feature: Asset type adapters behind the generic write tools (spec 021, T018, SC-004)
  The three generic tools take their `type` union from the adapters, so a new asset type is one adapter and the tool
  list stays the same. Fakes only.

  Background:
    Given the library tools with the built-in adapters and one made-up adapter for the type "rune"

  Scenario: The same three tools accept a made-up type and the tool list is unchanged
    When the tools are listed for an edit token
    Then the tool names should be the same as without the made-up adapter
    And the "type" choices of "library_create_asset" should include "rune"
    When an edit token calls "library_create_asset" with {"type":"rune","language":"en","glyph":"ᚠ"}
    Then the call should succeed with the field "type" equal to "rune"
    And the call should succeed with the field "glyph" equal to "ᚠ"
    And the field "key" should equal "en.rune.fake-1"
    When an edit token calls "library_update_asset" with {"key":"en.rune.fake-1","glyph":"ᚢ"}
    Then the call should succeed with the field "glyph" equal to "ᚢ"
    When an edit token calls "library_delete_asset" with {"key":"en.rune.fake-1"}
    Then the call should succeed with the field "deleted" equal to true

  Scenario: Fields of the made-up type are checked by the made-up adapter
    When an edit token calls "library_create_asset" with {"type":"rune","language":"en"}
    Then the call should fail with "VALIDATION"
    When an edit token calls "library_create_asset" with {"type":"rune","language":"en","glyph":"ᚠ"}
    And an edit token calls "library_update_asset" with {"key":"en.rune.fake-1","text":"x"}
    Then the call should fail with "VALIDATION"

  Scenario: Deleting a referenced asset is REFERENCED, with the usages and the count
    Given the made-up adapter refuses deletes because 2 contents use the asset, listed by the usages service
    When an edit token calls "library_create_asset" with {"type":"rune","language":"en","glyph":"ᚠ"}
    And an edit token calls "library_delete_asset" with {"key":"en.rune.fake-1"}
    Then the call should fail with "REFERENCED"
    And the failure details should include the usage of the content "Level 1" and the count 2

  Scenario: An adapter that returns a malformed view is an internal error
    Given the made-up adapter returns a view without its glyph
    When an edit token calls "library_create_asset" with {"type":"rune","language":"en","glyph":"ᚠ"}
    Then the call should fail with "INTERNAL"

  Scenario: Every write is reported to the write log
    When an edit token calls "library_create_asset" with {"type":"rune","language":"en","glyph":"ᚠ"}
    Then the write log should list the asset "fake-1"

  Scenario: A failed usages lookup is not reported as no usages
    Given the made-up adapter refuses deletes because 2 contents use the asset, listed by the usages service
    And the usages service fails
    When an edit token calls "library_create_asset" with {"type":"rune","language":"en","glyph":"ᚠ"}
    And an edit token calls "library_delete_asset" with {"key":"en.rune.fake-1"}
    Then the call should fail with "REFERENCED"
    And the failure details should include the count 2 and no usages
    And a "usages lookup failed" warning should have been logged

  Scenario: A long list of usages is capped at 50 and flagged
    Given the made-up adapter refuses deletes because 2 contents use the asset, listed by the usages service
    And the usages service lists 80 usages
    When an edit token calls "library_create_asset" with {"type":"rune","language":"en","glyph":"ᚠ"}
    And an edit token calls "library_delete_asset" with {"key":"en.rune.fake-1"}
    Then the call should fail with "REFERENCED"
    And the failure details should list 50 usages and be marked truncated

  Scenario: Two adapters may declare the same update field only when it is the same kind of value
    When the library tools are built with a made-up adapter whose update field "text" is a number
    Then building them should fail naming the field "text"
    When the library tools are built with the built-in adapters
    Then the update schema of "library_update_asset" should describe the per-type limits of "text"

