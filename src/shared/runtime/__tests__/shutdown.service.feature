Feature: Graceful shutdown
  A signal drains the instance, lets in-flight requests finish, closes the database and exits.

  Background:
    Given a running server with requests in flight and a shutdown timeout of 10000 ms

  Scenario: A clean shutdown drains, waits, closes and exits 0
    When "SIGTERM" is received
    Then the instance should be draining
    And the server should stop accepting connections
    And the database should still be open
    When the in-flight requests finish
    Then the database should be closed
    And the process should exit with 0
    And the shutdown timer should be cleared

  Scenario: Requests that never finish hit the timeout
    When "SIGTERM" is received
    And 10000 ms pass
    Then the process should exit with 1

  Scenario: A second signal forces the exit
    When "SIGTERM" is received
    And "SIGINT" is received
    Then the process should exit with 1
