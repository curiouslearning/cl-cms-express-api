Feature: Deployment names are safe tokens (spec 016 T015)
  CMS_DEPLOYMENT marks the database and `db status` prints it on its own `deployment:` line, which the deploy script
  compares with CMS_DEPLOYMENT. So a name is a lower-case letter, then up to 31 lower-case letters, digits or "-", and
  never "none" (what `status` prints for an unmarked database). No database is contacted in these scenarios.

  Scenario Outline: Marking refuses an unsafe name before touching the database
    When the database is marked as "<value>"
    Then marking should fail naming "CMS_DEPLOYMENT" and "the database was not marked"
    And the database should not have been touched

    Examples:
      | value      |
      | none       |
      | Test       |
      | test_1     |
      |            |
      | test\nx    |

  Scenario Outline: The rule, name by name
    Then "<value>" should be <verdict> as a deployment name

    Examples:
      | value                             | verdict  |
      | test                              | accepted |
      | production                        | accepted |
      | pr-7                              | accepted |
      | abcdefghijklmnopqrstuvwxyz012345  | accepted |
      | abcdefghijklmnopqrstuvwxyz0123456 | refused  |
      | none                              | refused  |
      | nonexistent                       | accepted |
      | 7up                               | refused  |
