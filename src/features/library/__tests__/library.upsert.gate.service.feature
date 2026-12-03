Feature: The apply gate (spec 021, research R19)
  Only a set number of upsert applies run at once in a process; the others wait for their turn without holding a
  database connection, in arrival order, and are refused with CONFLICT when they wait too long.

  Scenario: Works run one at a time in arrival order
    Given a gate of size 1 that waits up to 1000 ms
    When 3 works are submitted at once and each takes 20 ms
    Then they ran in the order 1, 2, 3 and never more than 1 at the same time

  Scenario: A gate of size 2 runs two at once
    Given a gate of size 2 that waits up to 1000 ms
    When 4 works are submitted at once and each takes 20 ms
    Then they ran in the order 1, 2, 3, 4 and never more than 2 at the same time

  Scenario: A work that waits longer than the limit is refused with CONFLICT and never runs
    Given a gate of size 1 that waits up to 50 ms
    When 2 works are submitted at once and each takes 300 ms
    Then work 2 was refused with CONFLICT "Another library import is running; try again shortly"
    And only work 1 ran

  Scenario: A failing work releases its place
    Given a gate of size 1 that waits up to 1000 ms
    When a work that fails is followed by a work that succeeds
    Then the first work's error reached its caller and the second work ran

  Scenario: A work waiting for its turn does not keep the process alive (CLT-163)
    Given a gate of size 1 that waits up to 60000 ms
    When a work holds the gate while a second work waits for its turn
    Then the waiting work's timer does not keep the process alive
    And the waiting work ran once the first one finished
