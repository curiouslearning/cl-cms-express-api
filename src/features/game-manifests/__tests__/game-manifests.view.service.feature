Feature: What a manifest shows (#121)
  viewGameManifest turns a stored manifest and the loaded packs into the manifest the API answers: each game with the
  pinned and the newest version of each part, its problems, whether it would ship, and the games available to add. It
  is pure: every scenario gives its own packs. Pack ids are "<kind>-<engine>[-<book>][-<lang>]-v<version>"; an empty
  pin cell pins the part's v1, "-" pins nothing.

  Background:
    Given the packs:
      | kind   | engine | book    | lang | version | ready |
      | engine | ftm    |         |      | 11      | yes   |
      | engine | ftm    |         |      | 12      | yes   |
      | lang   | ftm    |         | sw   | 3       | yes   |
      | engine | crwp   |         |      | 4       | yes   |
      | core   | crwp   | the-cat |      | 2       | yes   |
      | lang   | crwp   | the-cat | sw   | 7       | yes   |
      | core   | crwp   | the-dog |      | 1       | yes   |
      | lang   | crwp   | the-dog | sw   | 2       | yes   |
      | lang   | crwp   | the-dog | sw   | 3       | no    |

  Scenario: Each game shows the version it pins and says when a newer one exists (Story 5, scenario 1)
    Given the Swahili manifest holds:
      | appKey       | engine         | core                 | lang                    | title          |
      | ftm          | engine-ftm-v11 | -                    | lang-ftm-sw-v3          |                |
      | crwp:the-cat | engine-crwp-v4 | core-crwp-the-cat-v2 | lang-crwp-the-cat-sw-v7 | The Cat (Paka) |
    When the manifest is viewed
    Then the games should be "ftm, crwp:the-cat"
    And the part "engine" of "ftm" should pin "engine-ftm-v11" v11 ready, the newest "engine-ftm-v12" v12, newer available
    And the part "lang" of "ftm" should pin "lang-ftm-sw-v3" v3 ready, the newest "lang-ftm-sw-v3" v3, not newer
    And the parts of "ftm" should be "engine, lang"
    And the parts of "crwp:the-cat" should be "engine, core, lang"
    And the game "crwp:the-cat" should match:
      """
      { "appId": "crwp:the-cat::sw", "engine": "crwp", "book": "the-cat", "position": 2, "title": "The Cat (Paka)",
        "defaultTitle": "The Cat", "isDefaultTitle": false, "enabled": true, "problems": [], "visible": true }
      """
    And the summary should count 2 games, 2 visible and 0 with problems

  Scenario: A new upload changes no pin; the manifest shows it as newer (Story 5, scenario 7)
    Given the Swahili manifest holds:
      | appKey | engine         | core | lang           |
      | ftm    | engine-ftm-v12 | -    | lang-ftm-sw-v3 |
    And a pack "engine" of "ftm" v13 is uploaded
    When the manifest is viewed
    Then the part "engine" of "ftm" should pin "engine-ftm-v12" v12 ready, the newest "engine-ftm-v13" v13, newer available

  Scenario: Games with a ready language pack that are not in the manifest are available to add, with what add would pin
    Given the Swahili manifest holds:
      | appKey | engine         | core | lang           |
      | ftm    | engine-ftm-v11 | -    | lang-ftm-sw-v3 |
    When the manifest is viewed
    Then the available games should be "crwp:the-cat, crwp:the-dog"
    And the available game "crwp:the-dog" should match:
      """
      { "engine": "crwp", "book": "the-dog", "defaultTitle": "The Dog",
        "newest": [{ "kind": "engine", "id": "engine-crwp-v4", "version": 4 }, { "kind": "core", "id": "core-crwp-the-dog-v1", "version": 1 },
                   { "kind": "lang", "id": "lang-crwp-the-dog-sw-v2", "version": 2 }] }
      """

  Scenario: A game whose only language packs are not ready is not available
    Given only the packs:
      | kind | engine | book    | lang | version | ready |
      | lang | crwp   | the-cat | sw   | 1       | no    |
    And the Swahili manifest holds:
      | appKey |
    When the manifest is viewed
    Then the available games should be ""

  Scenario: A pinned version that is gone shows the problem and does not ship (Story 6, scenario 3)
    Given the Swahili manifest holds:
      | appKey | engine        | core | lang           |
      | ftm    | engine-ftm-v9 | -    | lang-ftm-sw-v3 |
    When the manifest is viewed
    Then the game "ftm" should match:
      """
      { "problems": [{ "code": "pinned-version-missing", "kind": "engine", "itemId": "engine-ftm-v9" }], "visible": false }
      """
    And the part "engine" of "ftm" should pin nothing, the newest "engine-ftm-v12" v12, not newer
    And the summary should count 1 game, 0 visible and 1 with problems

  Scenario: A game that is off is shown and not visible; a pinned pack not ready is a problem
    Given the Swahili manifest holds:
      | appKey       | engine         | core                 | lang                    | enabled |
      | ftm          | engine-ftm-v11 | -                    | lang-ftm-sw-v3          | false   |
      | crwp:the-dog | engine-crwp-v4 | core-crwp-the-dog-v1 | lang-crwp-the-dog-sw-v3 | true    |
    When the manifest is viewed
    Then the game "ftm" should match:
      """
      { "enabled": false, "problems": [], "visible": false }
      """
    And the part "lang" of "crwp:the-dog" should pin "lang-crwp-the-dog-sw-v3" v3 not ready, the newest "lang-crwp-the-dog-sw-v3" v3, not newer
    And the game "crwp:the-dog" should match:
      """
      { "problems": [{ "code": "pack-not-ready", "pack": { "id": "lang-crwp-the-dog-sw-v3", "kind": "lang", "version": 3 } }], "visible": false }
      """
    And the summary should count 2 games, 0 visible and 1 with problems
