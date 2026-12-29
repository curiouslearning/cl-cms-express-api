Feature: Every change of a group is on record (Git Issue #65, R-54)
  Each stored change is one entry with the group's id and, when a manifest is given or taken away, the id of each
  manifest involved. A request that changes nothing leaves none.

  Background:
    Given I am signed in as an admin
    And I POST "/api/game-manifests" with:
      """
      { "purpose": "pilot", "langCode": "es", "name": "Spanish pilot" }
      """
    And I remember the response field "id" as "first"
    And I POST "/api/game-manifests" with:
      """
      { "purpose": "study", "langCode": "es", "name": "Spanish study" }
      """
    And I remember the response field "id" as "second"
    And I POST "/api/groups" with:
      """
      { "code": "pilot-north", "name": "North" }
      """
    And I remember the response field "id" as "group"
    And I send PUT "/api/groups/{{group}}/manifests/{{first}}" with the body {}
    And the response status should be 200

  Scenario: Replacing a manifest names the group, the new manifest and the one it replaced
    When I send PUT "/api/groups/{{group}}/manifests/{{second}}" with the body {}
    And I GET "/api/audit-log?record={{first}}&recordType=group"
    Then the response field "total" should equal 2
    And the response field "items.0" should match:
      """
      { "kind": "change", "outcome": "succeeded", "recordType": "group", "actor": { "email": "admin@curiouslearning.org" },
        "change": { "operation": "PUT /api/groups/{id}/manifests/{manifestId}", "status": 200 } }
      """
    And the response field "items.0.change.records.0" should be the remembered "group"
    And the response field "items.0.change.records.1" should be the remembered "second"
    And the response field "items.0.change.records.2" should be the remembered "first"

  Scenario: Every change of a group is found by the group
    When I PATCH "/api/groups/{{group}}" with:
      """
      { "name": "North schools" }
      """
    And I DELETE "/api/groups/{{group}}/manifests/{{first}}"
    And I GET "/api/audit-log?record={{group}}"
    Then the response field "total" should equal 4
    And the audit log should hold one change "POST /api/groups" whose records include "{{group}}"
    And the audit log should hold one change "PUT /api/groups/{id}/manifests/{manifestId}" whose records include "{{group}}", "{{first}}"
    And the audit log should hold one change "PATCH /api/groups/{id}" whose records include "{{group}}"
    And the audit log should hold one change "DELETE /api/groups/{id}/manifests/{manifestId}" whose records include "{{group}}", "{{first}}"

  Scenario: A request that changes nothing leaves no entry
    When I send PUT "/api/groups/{{group}}/manifests/{{first}}" with the body {}
    Then the response status should be 200
    When I PATCH "/api/groups/{{group}}" with:
      """
      { "name": "North" }
      """
    Then the response status should be 200
    When I GET "/api/audit-log?record={{group}}"
    Then the response field "total" should equal 2

  Scenario: A language deleted with a manifest the group lists is in the group's history
    Given I POST "/api/languages" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    And I POST "/api/game-manifests" with:
      """
      { "purpose": "pilot", "langCode": "pt", "name": "Portuguese pilot" }
      """
    And I remember the response field "id" as "portuguese"
    And I send PUT "/api/groups/{{group}}/manifests/{{portuguese}}" with the body {}
    When I DELETE "/api/languages/pt"
    Then the response status should be 204
    And the audit log should hold one change "DELETE /api/languages/{code}" whose records include "pt", "{{group}}"
    When I GET "/api/audit-log?record={{group}}"
    Then the response field "items.0.change.operation" should equal "DELETE /api/languages/{code}"
