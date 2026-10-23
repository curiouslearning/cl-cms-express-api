Feature: Graceful shutdown
  A signal drains the instance, lets in-flight requests finish and exits.

  Background:
    Given a running server with requests in flight and a shutdown timeout of 10000 ms

  Scenario: A clean shutdown drains, waits and exits 0
    When "SIGTERM" is received
    Then the instance should be draining
    And the server should stop accepting connections
    And the process should not have exited yet
    When the in-flight requests finish
    Then the process should exit with 0
    And the shutdown timer should be cleared

  Scenario: Requests that never finish hit the timeout
    When "SIGTERM" is received
    And 10000 ms pass
    Then the process should exit with 1

  Scenario: A second signal forces the exit
    When "SIGTERM" is received
    And "SIGINT" is received
    Then the process should exit with 1

  Scenario: The database closes after the server and before the exit (spec 013)
    Given the database closes only when told
    When "SIGTERM" is received
    And the in-flight requests finish
    Then the database should be closing
    And the process should not have exited yet
    When the database finishes closing
    Then the process should exit with 0
    And the shutdown timer should be cleared
    And the server should have closed before the database

  Scenario: A database that fails to close makes the exit code 1 (spec 013)
    Given the database closes only when told
    When "SIGTERM" is received
    And the in-flight requests finish
    And the database fails to close
    Then the process should exit with 1

  Scenario: A database that never closes is cut by the shutdown timeout (spec 013)
    Given the database closes only when told
    When "SIGTERM" is received
    And the in-flight requests finish
    And 10000 ms pass
    Then the process should exit with 1
