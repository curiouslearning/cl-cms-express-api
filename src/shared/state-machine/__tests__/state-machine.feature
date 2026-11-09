Feature: Reusable state machine (spec 020)
  A model-agnostic set of states and allowed moves. The examples use an invented "order" machine: states placed,
  shipped and cancelled; placed to shipped, placed to cancelled, shipped to cancelled.

  Scenario: Allowed and refused moves
    Given the order machine
    Then the move placed to shipped is allowed
    And the move placed to cancelled is allowed
    And the move shipped to placed is refused
    And the move placed to placed is refused
    And the move cancelled to placed is refused

  Scenario: next lists the allowed targets in declared order
    Given the order machine
    Then the targets from placed are "shipped,cancelled"
    And the targets from shipped are "cancelled"
    And the targets from cancelled are ""

  Scenario: Asserting a move
    Given the order machine
    Then asserting placed to shipped for order "A1" passes
    And asserting shipped to placed for order "A1" fails with 409 'Cannot change order "A1" from shipped to placed'
    And the error code is "INVALID_TRANSITION" and its details are from "shipped", to "placed", allowed "cancelled"

  Scenario: An unknown target is a validation error, never a conflict
    Given the order machine
    Then asserting placed to lost for order "A1" fails as a validation error

  Scenario: An unknown stored state is corrupt data, answered generically and logged, not echoed
    Given the order machine
    Then asserting lost to placed for order "A1" fails as corrupt state
    And an HTTP request that asserts lost to placed answers 500 "CORRUPT_STATE" without "lost" and logs the subject and the stored value

  Scenario: An expected 503 is logged once, by the request line, not as a failed request
    Given the order machine
    Then an HTTP request that fails with a 503 logs one error line and no failed-request line

  Scenario: Questions about an unknown stored state do not throw
    Given the order machine
    Then the move lost to placed is refused
    And the targets from lost are ""
    And the targets from constructor are ""
    And the schema options are "placed,shipped,cancelled"

  Scenario: Describing a machine without metadata
    Given the order machine
    Then the description starts at "placed" with states "placed:placed:true,shipped:shipped:true,cancelled:cancelled:true"
    And the description has transitions "placed>shipped,placed>cancelled,shipped>cancelled"

  Scenario: Describing a machine with metadata
    Given the order machine with labels
    Then the description starts at "shipped" with states "placed:Placed:true,shipped:Shipped:true,cancelled:Cancelled:false"
    And the transition "placed>cancelled" is labelled "Cancel" with confirm "Really cancel?"
    And the transition "placed>shipped" is labelled "shipped" with no confirm

  Scenario: The router serves the description at GET /_states
    Given the order machine with labels
    Then GET /_states on its router answers 200 with the description

  Scenario: The schema accepts exactly the states
    Given the order machine
    Then the schema accepts "shipped"
    And the schema rejects "lost"

  Scenario Outline: A definition that does not hold together is a programming error
    Then defining a machine with <definition> throws "<message>"

    Examples:
      | definition                    | message                                  |
      | a state without transitions   | has no transitions                       |
      | a target that is not a state  | is not a declared state                  |
      | duplicate states              | duplicate state                          |
      | no states                     | at least one state                       |
      | transitions for a non-state   | which is not a declared state            |
      | a target listed twice         | lists a target twice                     |
      | metadata for a non-state      | Metadata is given for "x"                |
      | metadata for a missing move   | not in the transition table              |
      | metadata for an inherited key | not in the transition table              |
      | an initial state that is not declared | is not a declared state          |

  Scenario: The column helper refuses a default that is not a state
    Given the order machine
    Then the status column with the default "lost" is refused

  Scenario: The column helper stores a machine's state
    Given the order machine
    Then the status column "state" defaults to "placed", is not null and holds up to 32 characters
