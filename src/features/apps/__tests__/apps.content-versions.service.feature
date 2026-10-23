Feature: Live, served and mirrored content versions, and what the public endpoint answers (spec 017, contract §6.6)
  A content's live version per schema version is its newest one; the served version is the live one for the active
  schema version; the mirror follows the served version, else the newest live one. The public endpoint never serves an
  unresolved reference.

  Scenario: The newest version per schema version is live; the served one follows the active schema version
    Given the content versions, newest first:
      | id | schema |
      | v5 | S2     |
      | v4 | S1     |
      | v3 | S2     |
      | v2 | S1     |
      | v1 | S3     |
    Then the live versions should be "v5, v4, v1"
    And with "S1" active the served version should be "v4" and the mirror source "v4"
    And with "S2" active the served version should be "v5" and the mirror source "v5"
    And with "S9" active there should be no served version and the mirror source "v5"
    And with nothing active there should be no served version and the mirror source "v5"

  Scenario: An unversioned content has no live, served or mirrored version
    Given the content versions, newest first:
      | id | schema |
    Then the live versions should be ""
    And with "S1" active there should be no served version and no mirror source

  Scenario Outline: The public status follows contract §6.6
    Given a content that <versioned> versions, whose served version <served>, and whose stored document <stored>
    Then its public status should be "<status>"

    Examples:
      | versioned | served                                    | stored                 | status          |
      | has       | has references and a snapshot             | holds no reference     | served          |
      | has       | has no references and no snapshot         | holds no reference     | served          |
      | has       | has references and no snapshot            | holds no reference     | not-resolved    |
      | has       | does not exist                            | holds no reference     | missing-version |
      | has no    | does not exist                            | holds no reference     | legacy          |
      | has no    | does not exist                            | holds references       | not-resolved    |

  Scenario: A served version gives its snapshot when it has one, else its authoring document
    Then a served version with the data {"a":1} and the snapshot {"a":2} should serve {"a":2}
    And a served version with the data {"a":1} and no snapshot should serve {"a":1}
