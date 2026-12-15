Feature: Reading the requirements file of an engine or book ZIP (CLT-129 POC)
  An uploaded ZIP may carry `asset-requirements.json` at its root, or one folder down (D4). Only that file is unpacked.

  Scenario Outline: Where the file can sit
    Given a ZIP holding "<entry>"
    Then reading it should find <found>

    Examples:
      | entry                             | found      |
      | asset-requirements.json           | the file   |
      | game/asset-requirements.json      | the file   |
      | game/data/asset-requirements.json | no file    |
      | readme.txt                        | no file    |

  Scenario: A requirements file over 1 MB is refused before it is unpacked
    Given a ZIP whose requirements file unpacks to 2 MB
    Then reading it should fail with "too large"

  Scenario: A requirements file whose ZIP understates its size is refused by its packed size
    Given a ZIP whose requirements file understates its size
    Then reading it should fail with "too large"
