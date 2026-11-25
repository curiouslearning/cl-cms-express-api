Feature: Deleting one version never removes public files a publish may still list (spec 035, T010)
  The service over the mock content, a memory content store and fake revision references. The references are read
  before the delete (the live-revision rule) and again after the row is deleted (which public files may go). French
  Feed The Monster version 1 is c0000000-0000-4000-8000-000000000005.

  Background:
    Given the mock content with the public files of "c0000000-0000-4000-8000-000000000005"

  Scenario: Unused, the version's public files go and nothing stays pending
    When "editor@curiouslearning.org" deletes "c0000000-0000-4000-8000-000000000005"
    Then its public files should be gone
    And nothing should be pending

  Scenario: While a publish runs, the public files stay and the deletion stays pending
    Given the second read says a publish is running
    When "editor@curiouslearning.org" deletes "c0000000-0000-4000-8000-000000000005"
    Then its public files should still be there
    And "c0000000-0000-4000-8000-000000000005" should be pending

  Scenario: A revision published between the two reads keeps the public files
    Given the second read says the recent revisions use "c0000000-0000-4000-8000-000000000005"
    When "editor@curiouslearning.org" deletes "c0000000-0000-4000-8000-000000000005"
    Then its public files should still be there
    And "c0000000-0000-4000-8000-000000000005" should be pending

  Scenario: A public file that cannot be deleted leaves the deletion pending for the clean-up
    Given the content store fails to delete the icon of "c0000000-0000-4000-8000-000000000005"
    When "editor@curiouslearning.org" deletes "c0000000-0000-4000-8000-000000000005"
    Then "c0000000-0000-4000-8000-000000000005" should be pending
    And the version should no longer exist
