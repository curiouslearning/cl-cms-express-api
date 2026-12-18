Feature: One function chooses the live version of a pack slot (spec 029, CLT-206 AC3)
  pickLiveVersion returns the highest version number, whatever the status; equal versions go to the greater item id.
  No other code in the guarded v2 folders reads a pack's status or compares versions.

  Scenario Outline: The highest version is live
    Given the versions "<versions>"
    When the live version is picked
    Then the live version should be "<live>"
    And the versions should still be "<versions>"

    Examples:
      | versions                            | live            |
      |                                     | none            |
      | 1:a, 3:b, 2:c                       | 3:b             |
      | 1:a:production, 2:b:development     | 2:b:development |
      | 2:production-only:production        | 2:production-only:production |
      | 2:b, 2:a                            | 2:b             |
      | 2:a, 2:b                            | 2:b             |

  Scenario: The guarded folders choose versions only through pickLiveVersion
    Then the guarded folders should include "src/features/language-apps"
    And the guarded folders should include "src/features/v2-publish"
    And the guarded folders should include "src/features/content-items/mcp"
    And no source in the guarded folders other than the live-version file should read a status or compare versions

  Scenario Outline: The guard recognises a version choice made elsewhere
    Then the line "<line>" should be reported as <verdict>

    Examples:
      | line                                                    | verdict      |
      | const live = items.filter((i) => i.status === 'production'); | a violation |
      | items.sort((a, b) => b.version - a.version);            | a violation  |
      | if (item.version > best.version) best = item;           | a violation  |
      | const top = Math.max(...items.map((i) => i.version));   | a violation  |
      | version: item.version,                                  | fine         |
      | const versions = items.map((i) => i.version);           | fine         |
      | // a.version > b.version in a comment                   | fine         |
