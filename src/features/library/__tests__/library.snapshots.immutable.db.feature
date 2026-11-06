Feature: Snapshots cannot be changed in the database (spec 019 T020)
  Immutability is enforced by the schema, not only by the code: a trigger refuses every UPDATE and DELETE of a
  snapshot or one of its items.

  Background:
    Given the test database holds a snapshot of "en"

  Scenario Outline: A change to a snapshot row is refused
    When I try to run "<statement>"
    Then the database should refuse it as immutable
    And the snapshot and its items should be unchanged

    Examples:
      | statement                                                   |
      | update library_snapshots set digest = 'x'                   |
      | delete from library_snapshots                               |
      | update library_snapshot_items set text = 'x'                |
      | delete from library_snapshot_items                          |
