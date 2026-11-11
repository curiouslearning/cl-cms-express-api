Feature: A <domain>_change_status MCP tool built from any state machine (spec 022, T002)
  The builder takes a machine, an id input and a service call. Here it is proven on a second machine, a made-up review
  life cycle (pending, approved, rejected, published), whose id is `reviewId` (a UUID), not `code`, and which refuses
  `published` to AI clients. Languages is the builder's first real user (languages.status.mcp.feature).

  Background:
    Given a "reviews_change_status" tool built from the review machine, refusing "published" to AI clients

  Scenario: The input is the machine's: the id fields plus a status enum of its states
    When I list the tools as an "edit" token owned by an "admin"
    Then the tool "reviews_change_status" should take the properties "reviewId,status", both required
    And its "status" enum should be "pending,approved,rejected,published"
    And it should be titled "Change a review's status"
    And it should be annotated readOnly false, destructive false, idempotent false

  Scenario: The description is generated from the machine
    When I list the tools as an "edit" token owned by an "admin"
    Then its description should include "Reviews are checked by a person."
    And its description should include "published (Published, not offered in pickers)"
    And its description should include "pending → approved (Approve)"
    And its description should include "pending → rejected (Reject: The author is told why.)"
    And its description should include "Final (no move out): published."
    And its description should include "Not available to AI clients: moving to published (Publishing is a human decision)"
    And its description should not include "approved → published"

  Scenario: An upload token does not see it and cannot call it
    When I list the tools as an "upload" token owned by an "admin"
    Then the tool "reviews_change_status" should not be listed
    When an "upload" token calls it for the review "r1" with status "approved"
    Then the call should fail with "FORBIDDEN"

  Scenario: An allowed move calls the service with the parsed id and the target
    Given the review "r1" is "pending"
    When an "edit" token calls it for the review "r1" with status "approved"
    Then the call should succeed with the review "r1" "approved"
    And the service should have been called 1 time with the review "r1" and "approved"
    And the write log line should name the review "r1" with ok true

  Scenario: A target refused to AI clients is FORBIDDEN, with the reason, and the service is not called
    Given the review "r1" is "approved"
    When an "edit" token calls it for the review "r1" with status "published"
    Then the call should fail with "FORBIDDEN"
    And the failure message should be "Moving a review to published is not available to AI clients: Publishing is a human decision. A person makes this move in the CMS; no token can make it through MCP."
    And the failure message should not include "ask an admin"
    And the service should have been called 0 times
    And the write log line should name the review "r1" with ok false

  Scenario: A move the machine refuses is a CONFLICT naming the allowed moves and their labels
    Given the review "r1" is "rejected"
    When an "edit" token calls it for the review "r1" with status "approved"
    Then the call should fail with "CONFLICT"
    And the failure message should include "From rejected it can move to: pending (Reopen)"
    And the failure details should be {"from":"rejected","to":"approved","allowed":["pending"]}
    And the write log line should name the review "r1" with ok false

  Scenario: A refused move names a blocked target as not available to AI clients
    Given the review "r1" is "approved"
    When an "edit" token calls it for the review "r1" with status "rejected"
    Then the call should fail with "CONFLICT"
    And the failure message should include "From approved it can move to: published (Publish, not available to AI clients), pending (Reopen)"

  Scenario: A move out of a final state says the state is final
    Given the review "r1" is "published"
    When an "edit" token calls it for the review "r1" with status "pending"
    Then the call should fail with "CONFLICT"
    And the failure message should include "published is a final state: it cannot move"
    And the failure details should be {"from":"published","to":"pending","allowed":[]}

  Scenario: Any other error from the service passes through
    When an "edit" token calls it for the review "r9" with status "approved"
    Then the call should fail with "NOT_FOUND"
    And the failure message should include "not found"

  Scenario: An id that its schema refuses, an unknown status or a code field is a VALIDATION error
    When an "edit" token calls it with {"reviewId":"not-a-uuid","status":"approved"}
    Then the call should fail with "VALIDATION"
    When an "edit" token calls it with {"reviewId":"00000000-0000-4000-8000-000000000001","status":"gone"}
    Then the call should fail with "VALIDATION"
    When an "edit" token calls it with {"code":"r1","status":"approved"}
    Then the call should fail with "VALIDATION"
    And the service should have been called 0 times

  Scenario: The defaults can be overridden, and an id input with a status field is refused at build time
    Then a tool built with requires "upload" and destructive true should have those settings
    And building a tool whose id input has a "status" field should fail mentioning "the id input cannot have a"

  Scenario: An unknown record moved to a blocked target is NOT_FOUND, not FORBIDDEN, when the builder can check it (T009)
    When an "edit" token calls it for the review "r9" with status "published"
    Then the call should fail with "NOT_FOUND"
    And the service should have been called 0 times
    And the existence check should have run 1 time

  Scenario: The existence check runs only for a blocked target, so an allowed move costs no extra read
    Given the review "r1" is "pending"
    When an "edit" token calls it for the review "r1" with status "approved"
    Then the existence check should have run 0 times

  Scenario: Without an existence check the FORBIDDEN comes first (no read is made for it)
    Given an "unchecked_change_status" tool built from the review machine without an existence check
    When an "edit" token calls "unchecked_change_status" for the review "r9" with status "published"
    Then the call should fail with "FORBIDDEN"
    And the service should have been called 0 times
