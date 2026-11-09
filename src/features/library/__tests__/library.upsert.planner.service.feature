Feature: The upsert planner compares fields as the services store them (spec 021, review fix)
  A word's tags are stored as null when empty and read back as a list; an item's tags are compared after the same
  normalisation as the service applies, so a repeat of an import never reports a change that is not one.

  Scenario Outline: A word stored with <stored> tags and an item with <sent> tags is unchanged
    Given a word "cat" stored with tags <stored>
    When the planner compares the item {"text":"cat","segments":[],"tags":<sent>}
    Then the plan has 0 changed and 1 unchanged

    Examples:
      | stored | sent  |
      | null   | []     |
      | []     | []     |
      | ["x"]  | ["x"]  |

  Scenario: A word whose tags really differ is changed
    Given a word "cat" stored with tags null
    When the planner compares the item {"text":"cat","segments":[],"tags":["x"]}
    Then the plan has 1 changed and 0 unchanged
