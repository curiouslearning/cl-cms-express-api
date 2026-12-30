Feature: The review assignment tools (Git Issue #62)
  The tools call the service the REST routes call; the rules are in `review-assignments.service.feature`.

  @tool:review_assignments_create @tool:review_assignments_list @tool:review_assignments_get
  Scenario: An editor's token assigns a review by email, then reads what REST answers
    Given an "edit" token owned by a "user"
    When I call the tool "review_assignments_create" with {"language":"EN","selection":{"type":"grapheme","from":1,"to":2},"checklist":"text","reviewerEmail":"Admin@curiouslearning.org","dueOn":"2099-01-15"}
    Then the result is not an error
    And the result "assignment.reviewer.email" equals "admin@curiouslearning.org"
    And the result "assignment.progress.items" equals 2
    And the result "leftOut" equals 0
    And I remember the result field "assignment.id" as "id"
    And the audit log should hold one change "review_assignments_create" whose records include "{{id}}"
    When I call the tool "review_assignments_list" with {"language":"en","state":"open","limit":10}
    Then the result equals the REST response of GET "/api/review-assignments?language=en&state=open&limit=10"
    And the result "total" equals 1
    When I call the tool "review_assignments_list" with {"reviewer":"me"}
    Then the result "total" equals 0
    When I call the tool "review_assignments_get" with {"id":"{{id}}"}
    Then the result equals the REST response of GET "/api/review-assignments/{{id}}"
    When I list the tools
    Then the listed tool "review_assignments_list" should be annotated read-only
    And the listed tool "review_assignments_get" should be annotated read-only

  @tool:review_assignments_list @tool:review_assignments_get
  Scenario Outline: A token that cannot edit reads without names and has no tool to assign with
    Given an admin sends POST "/api/review-assignments" with {"language":"en","selection":{"type":"grapheme","from":1,"to":1},"checklist":"text","reviewerId":"b1000000-0000-4000-8000-000000000002","dueOn":"2099-01-15"}
    And I remember the REST response field "assignment.id" as "id"
    And an "<permission>" token owned by a "<role>"
    When I call the tool "review_assignments_list" with {}
    Then the result "items.0.reviewer" equals null
    And the result "items.0.createdBy" equals null
    When I call the tool "review_assignments_get" with {"id":"{{id}}"}
    Then the result "reviewer" equals null
    When I call the tool "review_assignments_list" with {"reviewer":"b1000000-0000-4000-8000-000000000002"}
    Then the result is an error "FORBIDDEN"
    When I list the tools
    Then the listed tools should not include "review_assignments_create"

    Examples:
      | permission | role        |
      | upload     | user        |
      | edit       | contributor |

  @tool:review_assignments_create
  Scenario Outline: What cannot be assigned is refused with what to change
    Given an "edit" token owned by a "user"
    When I call the tool "review_assignments_create" with {"language":"<language>","selection":{"type":"grapheme","from":1,"to":1},"checklist":"text","reviewerEmail":"<email>","dueOn":"2099-01-15"}
    Then the result is an error "<code>"
    And the error message should include "<text>"

    Examples:
      | language | email                          | code       | text                |
      | en       | contributor@curiouslearning.org | VALIDATION | admin or editor     |
      | xx       | editor@curiouslearning.org     | NOT_FOUND  | languages_list      |

  @tool:review_assignments_get
  Scenario: An unknown assignment is NOT_FOUND with a next step
    Given an "upload" token owned by a "contributor"
    When I call the tool "review_assignments_get" with {"id":"b1000000-0000-4000-8000-0000000000ff"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "review_assignments_list"

  Scenario Outline: Where the review flow is off, the tools are not there (REVIEWERS_ENABLED)
    Given the app is rebuilt with {"reviewersEnabled":false}
    And an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tools should include "library_get_summary"
    And the listed tools should not include "<tool>"
    When I call the tool "<tool>" with <input>
    Then the result is an error "NOT_FOUND"
    And the error message should include "<tool>"

    Examples:
      | tool                      | input                                         |
      | review_assignments_create | {}                                            |
      | review_assignments_list   | {}                                            |
      | review_assignments_get    | {"id":"b1000000-0000-4000-8000-0000000000ff"} |
