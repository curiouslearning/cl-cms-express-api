Feature: The previous image keeps working on the new data (#121 T024, expand/contract)
  Until pull request 3 the previous image (which has no language manifests) must publish the same games as this one:
  it builds each list from the old choices (language_app_overrides) alone. The Apps tab writes the language manifest
  and keeps those choices in step, so after any edit the old rule over the old choices lists the same apps, with the
  same state, titles and order, as the language manifest does (the pinned versions aside: the old rule takes the
  newest). On Postgres, through the whole app.

  Scenario: After Apps tab edits, the old rule over the old choices lists what the language manifest lists
    Given the app has started on a fresh database
    When an editor makes these Apps tab changes to "en":
      | change                                   |
      | state crwp:the-cat off                   |
      | title ftm "Feed (English)"               |
      | order crwp:the-cat, ftm                  |
      | state crwp:the-cat removed               |
      | state crwp:the-cat on                    |
      | reset ftm                                |
    And an editor makes these Apps tab changes to "sw":
      | change                                   |
      | state crwp:my-family off                 |
      | title crwp:my-family "My family"         |
    Then for "en" and "sw" the old rule over the stored choices lists the same apps, states, titles and order as the language manifest
