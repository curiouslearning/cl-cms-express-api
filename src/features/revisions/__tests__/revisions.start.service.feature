Feature: Starting a publish survives a simultaneous start (spec 032 research R3)
  On Postgres a simultaneous start makes the insert hit a unique violation. The violation is caught outside the
  transaction and a fresh read decides: someone is running, or try again.

  Scenario: The first attempt starts
    Given the start attempts will be "started"
    When a publish starts with retries
    Then it should have started after 1 attempt

  Scenario: A lost race with a running revision does not start
    Given the start attempts will be "unique violation"
    And revision 7 is running
    When a publish starts with retries
    Then it should not have started because revision 7 is running, after 1 attempt

  Scenario: A lost race whose winner has already ended is tried again
    Given the start attempts will be "unique violation, started"
    When a publish starts with retries
    Then it should have started after 2 attempts

  Scenario: Three lost races with nobody running give up
    Given the start attempts will be "unique violation, unique violation, unique violation, started"
    When a publish starts with retries
    Then the unique violation should be thrown after 3 attempts

  Scenario: Any other error is thrown at once
    Given the start attempts will be "connection lost, started"
    When a publish starts with retries
    Then the error "connection lost" should be thrown after 1 attempt
