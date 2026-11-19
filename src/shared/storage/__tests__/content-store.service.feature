Feature: A second object store for public content (spec 027, CLT-203)
  Public content (v2 files, packs, icons) has its own store, separate from the uploads: the fixed folder
  data/content with the local driver, the public bucket GCS_CONTENT_BUCKET with the gcs driver.

  Scenario: The mock repositories have an empty content store, separate from the uploads store
    Given the mock repositories
    When "static/ping.txt" is written to the content store
    Then the content store should have "static/ping.txt"
    And the uploads store should not have "static/ping.txt"

  Scenario: The Postgres repositories default to an empty content store too
    Given the Postgres repositories over an unused database client
    Then the content store should not have "static/ping.txt"
    And the content store should not be the uploads store

  Scenario: A local content store writes into its own folder, never the uploads folder
    Given a local content store in a temporary folder and a local uploads store in another
    When "static/ping.txt" is written to the content store
    Then the content folder should hold "static/ping.txt"
    And the uploads folder should not hold "static/ping.txt"

  Scenario: The configured content store opens the bucket named by GCS_CONTENT_BUCKET
    Given the configuration with the gcs driver, uploads bucket "cl-cms-test-uploads" and content bucket "cl-cms-test-content"
    When the content store is built from it
    Then the bucket "cl-cms-test-content" should have been opened, and no other

  Scenario Outline: The configured store takes its key rule from the caller, on both drivers (spec 028)
    Given a configured <driver> store whose keys must start with "static/"
    When "static/Big File.PNG" is written to the content store
    Then the content store should have "static/Big File.PNG"
    And writing "zips/x.zip" to the content store should be refused

    Examples:
      | driver |
      | local  |
      | gcs    |

  Scenario Outline: The repositories' content store follows the v2 content key rule; the uploads store keeps its own (spec 028)
    Given the <which>
    When "static/packs/AbC/files/Big File.PNG" is written to the content store
    Then the content store should have "static/packs/AbC/files/Big File.PNG"
    And writing "zips/x.zip" to the content store should be refused
    And writing "static/packs/AbC/files/Big File.PNG" to the uploads store should be refused

    Examples:
      | which                                                |
      | mock repositories                                    |
      | Postgres repositories over an unused database client |
