Feature: Uploads extract the pack into the content store (spec 028)
  The upload service extracts the ZIP and copies the icon into the public content store before it stores the private
  ZIP and icon and records the row; a failure anywhere removes what the upload wrote in both stores.

  Background:
    Given an upload service with recording content and uploads stores

  Scenario: The writes happen in order: pack files, manifest, content icon, private ZIP, private icon, row
    When a language pack with an icon is uploaded
    Then the upload should succeed
    And the recorded steps should be the pack files, then the manifest, the content icon, the private ZIP, the private icon and the row

  Scenario: A takeover after the extraction deletes every written key in both stores
    Given the claim will be taken over at the last fence check
    When a language pack with an icon is uploaded with a claim
    Then the upload should be refused with 409
    And every key written to either store should be gone
    And no row should have been recorded

  Scenario: One log line reports each extraction
    When a language pack with an icon is uploaded
    Then exactly one "pack extracted" info line should report the item id, the duration, the file count and the bytes

  Scenario Outline: Pack errors become HTTP errors with the editor's message
    Given <setup>
    When a language pack with an icon is uploaded
    Then the upload should be refused with <status> saying "<message>"
    And every key written to either store should be gone
    And no row should have been recorded

    Examples:
      | setup                                                  | status | message                                                                       |
      | the language pack has a file "../evil.js"               | 400    | ZIP entry "../evil.js" points outside the pack. Remove it and upload again.   |
      | the content store already holds the pack's "index.html" | 409    | This upload's files already exist in the content store. Upload again.         |
      | the content store already holds the item's icon         | 409    | This upload's files already exist in the content store. Upload again.         |
      | the content store fails every write                     | 503    | Could not store "*" from the ZIP. Nothing was kept; try again.                |
      | the content store fails to store the icon               | 503    | Could not store the icon. Nothing was kept; try again.                        |
      | the shutdown signal has fired                           | 503    | The server is restarting. Upload again in a minute.                           |

  Scenario: A refused existing icon is not deleted by the clean-up
    Given the content store already holds the item's icon
    When a language pack with an icon is uploaded
    Then the item's icon in the content store should still be the earlier one

  Scenario: With 2 extraction turns a third upload waits, then completes
    Given content store writes wait until released
    When three uploads start at once
    Then only 2 uploads should have started writing to the content store
    When the content store writes are released
    Then all three uploads should succeed

  Scenario: The local drivers: the temporary ZIP is moved into the uploads store after the extraction read it
    Given an upload service with local content and uploads stores in temporary folders
    When a language pack with an icon is uploaded from a temporary file
    Then the upload should succeed
    And the temporary file should be gone
    And the private ZIP should be byte-equal to the uploaded ZIP
    And the pack should be in the content folder

  Scenario: A refused language upload without an icon leaves the app visible on its earlier version (spec 029 Q6, US2 scenario 10)
    Given the "ftm" engine has a ready engine pack
    When a language pack with an icon is uploaded
    Then the upload should succeed
    And the "fr" app list should show "ftm" visible on the uploaded language pack
    When a language pack without an icon is uploaded
    Then the upload should be refused with 400 saying "A language pack needs its icon. Attach a PNG as the "icon" field."
    And the "fr" app list should show "ftm" visible on the uploaded language pack
