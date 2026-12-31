Feature: Users service
  Allowlist rules, independent of HTTP

  Scenario: Adding a user records who added them and when
    Given the clock reads "2026-10-01T09:00:00.000Z"
    When "admin@curiouslearning.org" adds "new@example.org" as a "contributor"
    Then the user should have been added by "admin@curiouslearning.org" at "2026-10-01T09:00:00.000Z"

  Scenario: A new user gets a new id (CLT-185)
    When "admin@curiouslearning.org" adds "new@example.org" as a "user"
    Then the user should have the id "c3000000-0000-4000-8000-000000000001"

  Scenario: A new user's old auto-add column is empty, and a removed user's is left as it was (Git Issue #45)
    Given "contributor@curiouslearning.org" is stored with the old auto-add manifest "m-1"
    And "contributor@curiouslearning.org" has been removed
    When "admin@curiouslearning.org" adds "new@example.org" as a "user"
    And "admin@curiouslearning.org" adds "contributor@curiouslearning.org" as a "contributor"
    Then the old auto-add column should be empty for "new@example.org" and "m-1" for "contributor@curiouslearning.org"

  Scenario: Removing a user deactivates them with when and by whom, then removes their tokens and sessions (CLT-185)
    Given the clock reads "2026-12-02T10:00:00.000Z"
    When the admin removes "editor@curiouslearning.org"
    Then the tokens and sessions of "editor@curiouslearning.org" should have been removed once, after the deactivation
    And "editor@curiouslearning.org" should be deactivated at "2026-12-02T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    And the allowlist should be "admin@curiouslearning.org, contributor@curiouslearning.org"

  Scenario: A removed user is not found, and cannot be removed twice (CLT-185)
    Given "editor@curiouslearning.org" has been removed
    When the admin reads "editor@curiouslearning.org"
    Then it should fail as not found
    When the admin removes "editor@curiouslearning.org"
    Then it should fail as not found

  Scenario: Re-adding a removed email brings back the same user with the new entry (CLT-185)
    Given "editor@curiouslearning.org" has been removed
    And the clock reads "2026-12-02T12:00:00.000Z"
    When "admin@curiouslearning.org" adds "editor@curiouslearning.org" as a "contributor"
    Then the user should have the id "b1000000-0000-4000-8000-000000000002"
    And the tokens and sessions of "editor@curiouslearning.org" should have been removed again after the reactivation
    And the user should have been added by "admin@curiouslearning.org" at "2026-12-02T12:00:00.000Z"
    And the allowlist should be "admin@curiouslearning.org, contributor@curiouslearning.org, editor@curiouslearning.org"

  Scenario: Adding an active email conflicts (CLT-185)
    When "admin@curiouslearning.org" adds "editor@curiouslearning.org" as a "user"
    Then it should fail as a conflict
    And the tokens and sessions of "editor@curiouslearning.org" should not have been removed

  Scenario: Two admins re-adding one removed email at once: only the one that wins cleans up (CLT-185)
    Given "editor@curiouslearning.org" has been removed
    When two admins add "editor@curiouslearning.org" as a "user" at the same time
    Then one should be added and the other should fail as a conflict
    And the tokens and sessions of "editor@curiouslearning.org" should have been removed again after the reactivation

  Scenario: A re-add whose clean-up fails still answers the user, and reports the failure (CLT-185)
    Given "editor@curiouslearning.org" has been removed
    And the clean-up of tokens and sessions fails
    When "admin@curiouslearning.org" adds "editor@curiouslearning.org" as a "contributor"
    Then the user should have the id "b1000000-0000-4000-8000-000000000002"
    And the clean-up failure for "editor@curiouslearning.org" should have been reported
    And the allowlist should be "admin@curiouslearning.org, contributor@curiouslearning.org, editor@curiouslearning.org"

  Scenario: A removal whose clean-up fails still removes the user, and reports the failure (Git Issue #71)
    Given the clock reads "2026-12-14T10:00:00.000Z"
    And the clean-up of tokens and sessions fails
    When the admin removes "editor@curiouslearning.org"
    Then the removal should succeed
    And "editor@curiouslearning.org" should be deactivated at "2026-12-14T10:00:00.000Z" by "b1000000-0000-4000-8000-000000000001"
    And the clean-up failure for "editor@curiouslearning.org" should have been reported
    And the allowlist should be "admin@curiouslearning.org, contributor@curiouslearning.org"

  Scenario: Every user, active or deactivated, with their status (#117)
    Given the clock reads "2026-12-16T09:00:00.000Z"
    And "editor@curiouslearning.org" has been removed
    When the admin lists the users with the status "all"
    Then the list should be "admin@curiouslearning.org active, contributor@curiouslearning.org active, editor@curiouslearning.org deactivated at 2026-12-16T09:00:00.000Z"

  Scenario: Only the deactivated users (#117)
    Given the clock reads "2026-12-16T09:00:00.000Z"
    And "editor@curiouslearning.org" has been removed
    When the admin lists the users with the status "deactivated"
    Then the list should be "editor@curiouslearning.org deactivated at 2026-12-16T09:00:00.000Z"

  Scenario: Without a status the list is the active users, as before (#117)
    Given "editor@curiouslearning.org" has been removed
    When the admin lists the users
    Then the list should be "admin@curiouslearning.org active, contributor@curiouslearning.org active"

  Scenario: A removed user who is added again is listed once, active (#117)
    Given "editor@curiouslearning.org" has been removed
    And "admin@curiouslearning.org" adds "editor@curiouslearning.org" as a "user"
    When the admin lists the users with the status "all"
    Then the list should be "admin@curiouslearning.org active, contributor@curiouslearning.org active, editor@curiouslearning.org active"

  Scenario: A user removed, added again and removed again is listed once, with the latest removal time (#117)
    Given the clock reads "2026-12-16T09:00:00.000Z"
    And "editor@curiouslearning.org" has been removed
    And "admin@curiouslearning.org" adds "editor@curiouslearning.org" as a "user"
    And the clock reads "2026-12-16T10:00:00.000Z"
    And "editor@curiouslearning.org" has been removed
    When the admin lists the users with the status "all"
    Then the list should be "admin@curiouslearning.org active, contributor@curiouslearning.org active, editor@curiouslearning.org deactivated at 2026-12-16T10:00:00.000Z"

  Scenario: A reviewer covers the languages the admin gives, once each (Git Issue #61)
    When the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr", "es", "FR"]
    Then the review languages of "r@example.org" should be ["fr", "es"]
    When the admin changes "r@example.org" to "game-reviewer"
    Then the review languages of "r@example.org" should be ["fr", "es"]
    When the admin changes "r@example.org" reviewing ["es"]
    Then the review languages of "r@example.org" should be ["es"]

  Scenario: A reviewer added without languages covers none (Git Issue #61)
    When the admin adds "r@example.org" as a "game-reviewer" with no review languages
    Then the review languages of "r@example.org" should be []

  Scenario: Becoming staff clears the review languages (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    When the admin changes "r@example.org" to "user"
    Then the review languages of "r@example.org" should be []

  Scenario: A list left on a staff member gives them nothing when they become a reviewer (Git Issue #61)
    Given the stored review languages of the staff member "editor@curiouslearning.org" are ["fr"]
    When the admin changes "editor@curiouslearning.org" to "asset-reviewer"
    Then the review languages of "editor@curiouslearning.org" should be []

  Scenario: A change decided on a role that someone else has just changed is a conflict (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    And another admin makes "r@example.org" a "contributor" right after the next read
    When the admin changes "r@example.org" reviewing ["fr", "es"]
    Then it should fail as a conflict
    And the review languages stored for "r@example.org" should be null

  Scenario: A change made on a page that still showed another role is a conflict (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    When the admin, who saw "r@example.org" as a "contributor", changes them to "user"
    Then it should fail with "The role of r@example.org was changed by someone else; reload and try again"
    And the stored role of "r@example.org" should be "asset-reviewer"
    When the admin, who saw "r@example.org" as an "asset-reviewer", changes them to "user"
    Then the role of "r@example.org" should be "user"

  Scenario: Languages chosen on a page that still showed others are a conflict (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    When the admin, who saw "r@example.org" reviewing ["fr", "es"], has them review ["fr", "es"]
    Then it should fail with "The languages of r@example.org were changed by someone else; reload and try again"
    And the review languages stored for "r@example.org" should be ["fr"]
    When the admin, who saw "r@example.org" reviewing ["fr"], has them review ["fr", "es"]
    Then the review languages of "r@example.org" should be ["fr", "es"]

  Scenario: Languages taken away at the same moment are not given back (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr", "es"]
    And another admin has "r@example.org" review ["fr"] right after the next read
    When the admin, who saw "r@example.org" reviewing ["fr", "es"], has them review ["es", "fr"]
    Then it should fail with "The languages of r@example.org were changed by someone else; reload and try again"
    And the review languages stored for "r@example.org" should be ["fr"]

  Scenario: A change of a user removed at the same moment is not found (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    And another admin removes "r@example.org" right after the next read
    When the admin changes "r@example.org" reviewing ["es"]
    Then it should fail as not found

  Scenario: An admin who was just demoted changes nobody (Git Issue #61)
    Given the admin adds "second@example.org" as an "admin" with no review languages
    And the admin "second@example.org" takes the acting admin's role away right after the next read
    When the admin changes "second@example.org" to "user"
    Then it should fail as a conflict
    And the stored role of "second@example.org" should be "admin"

  Scenario: An admin who was just demoted removes nobody (Git Issue #61)
    Given the admin adds "second@example.org" as an "admin" with no review languages
    And the admin "second@example.org" takes the acting admin's role away right after the next read
    When the admin removes "second@example.org"
    Then it should fail as a conflict
    And the allowlist should be "admin@curiouslearning.org, contributor@curiouslearning.org, editor@curiouslearning.org, second@example.org"

  Scenario: An admin removed while their add is in flight adds nobody and brings nobody back (Git Issue #61)
    Given "editor@curiouslearning.org" has been removed
    And the admin adds "second@example.org" as an "admin" with no review languages
    And "second@example.org" removes the acting admin right before the next add is stored
    When the admin adds "new@example.org" as an "admin" with no review languages
    Then it should fail with "The admins were changed by someone else at the same moment; reload and try again"
    When the admin adds "editor@curiouslearning.org" as a "user" with no review languages
    Then it should fail as a conflict
    And the allowlist should be "contributor@curiouslearning.org, second@example.org"

  Scenario: A token from before someone became a reviewer does not come back with them (Git Issue #61)
    When the admin changes "editor@curiouslearning.org" to "asset-reviewer"
    Then the tokens deleted should be those of "editor@curiouslearning.org", at the role "asset-reviewer"
    When the admin changes "editor@curiouslearning.org" to "game-reviewer"
    Then no more tokens should have been deleted
    When the admin changes "editor@curiouslearning.org" to "user"
    Then the tokens deleted should be those of "editor@curiouslearning.org", at the role "game-reviewer"
    When the admin changes "editor@curiouslearning.org" to "contributor"
    Then no more tokens should have been deleted

  Scenario: A new reviewer whose tokens could not be deleted is still a reviewer, and is not staff again until they are (Git Issue #61)
    Given the clean-up of tokens and sessions fails
    When the admin changes "editor@curiouslearning.org" to "asset-reviewer"
    Then the role of "editor@curiouslearning.org" should be "asset-reviewer"
    And the clean-up failure for "editor@curiouslearning.org" should have been reported
    When the admin changes "editor@curiouslearning.org" to "user"
    Then it should fail with "the token store is down"
    And the stored role of "editor@curiouslearning.org" should be "asset-reviewer"

  Scenario Outline: Review languages are refused for staff, and for a language the CMS does not have (Git Issue #61)
    When the admin adds "r@example.org" as a "<role>" reviewing <languages>
    Then it should fail as a bad request mentioning "<reason>"

    Examples:
      | role           | languages     | reason                              |
      | user           | ["fr"]        | Only a reviewer has review languages |
      | asset-reviewer | ["fr", "xx"]  | Unknown language                    |

  Scenario: A language deleted while it is being given to a reviewer is refused (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["es"]
    And the language "fr" is deleted right after the service checks it
    When the admin adds "new@example.org" as an "asset-reviewer" reviewing ["fr"]
    Then it should fail as a bad request mentioning "Unknown language"
    And the allowlist should be "admin@curiouslearning.org, contributor@curiouslearning.org, editor@curiouslearning.org, r@example.org"

  Scenario: No reviewer role is given while reviewer accounts are switched off (Git Issue #61)
    Given reviewer accounts are switched off
    When the admin adds "r@example.org" as an "asset-reviewer" with no review languages
    Then it should fail as a bad request mentioning "Reviewer accounts are not switched on in this environment"
    When the admin changes "editor@curiouslearning.org" to "game-reviewer"
    Then it should fail as a bad request mentioning "Reviewer accounts are not switched on in this environment"

  Scenario: A removed reviewer is not added back while reviewer accounts are switched off (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    And "r@example.org" has been removed
    And reviewer accounts are switched off
    When the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    Then it should fail as a bad request mentioning "Reviewer accounts are not switched on in this environment"
    When the admin adds "r@example.org" as a "contributor" with no review languages
    Then the role of "r@example.org" should be "contributor"

  Scenario: A stored reviewer gets nothing more while reviewer accounts are switched off, and can be taken out (Git Issue #61)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr", "es"]
    And reviewer accounts are switched off
    When the admin changes "r@example.org" reviewing ["es"]
    Then the review languages of "r@example.org" should be ["es"]
    When the admin changes "r@example.org" reviewing ["es", "fr"]
    Then it should fail as a bad request mentioning "Reviewer accounts are not switched on in this environment"
    When the admin changes "r@example.org" reviewing ["fr"]
    Then it should fail as a bad request mentioning "Reviewer accounts are not switched on in this environment"
    When the admin changes "r@example.org" to "game-reviewer"
    Then it should fail as a bad request mentioning "Reviewer accounts are not switched on in this environment"
    When the admin changes "r@example.org" reviewing []
    Then the review languages of "r@example.org" should be []
    When the admin changes "r@example.org" to "user"
    Then the role of "r@example.org" should be "user"

  Scenario: Staff are added and changed as before while reviewer accounts are switched off (Git Issue #61)
    Given reviewer accounts are switched off
    When the admin adds "s@example.org" as a "contributor" with no review languages
    Then the role of "s@example.org" should be "contributor"
    When the admin changes "s@example.org" to "user"
    Then the role of "s@example.org" should be "user"

  Scenario: The access a person had and has, for the audit log (Git Issue #178)
    When the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    Then the access should have changed from null to { "role": "asset-reviewer", "reviewLanguages": ["fr"] }
    When the admin changes "r@example.org" reviewing ["fr", "es"]
    Then the access should have changed from { "role": "asset-reviewer", "reviewLanguages": ["fr"] } to { "role": "asset-reviewer", "reviewLanguages": ["fr", "es"] }
    When the admin changes "r@example.org" to "game-reviewer"
    Then the access should have changed from { "role": "asset-reviewer", "reviewLanguages": ["fr", "es"] } to { "role": "game-reviewer", "reviewLanguages": ["fr", "es"] }
    When the admin changes "r@example.org" to "user"
    Then the access should have changed from { "role": "game-reviewer", "reviewLanguages": ["fr", "es"] } to { "role": "user", "reviewLanguages": [] }

  Scenario: A change that gives and takes no access says so (Git Issue #178)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr", "es"]
    When the admin notes "Swahili reviewer" on "r@example.org"
    Then no access should have changed
    When the admin changes "r@example.org" to "asset-reviewer" reviewing ["es", "fr"]
    Then no access should have changed

  Scenario: A removed person who is added back had no access (Git Issue #178)
    Given "editor@curiouslearning.org" has been removed
    When the admin adds "editor@curiouslearning.org" as a "contributor" with no review languages
    Then the access should have changed from null to { "role": "contributor", "reviewLanguages": [] }

  Scenario: What a person had is what the change replaced, not what was read earlier (Git Issue #178)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    And another admin has "r@example.org" review ["es"] right after the next read
    When the admin changes "r@example.org" reviewing ["fr", "es"]
    Then the access should have changed from { "role": "asset-reviewer", "reviewLanguages": ["es"] } to { "role": "asset-reviewer", "reviewLanguages": ["fr", "es"] }

  Scenario: A removal takes away the access the person had (review of #178)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    When the admin removes "r@example.org"
    Then the access should have changed from { "role": "asset-reviewer", "reviewLanguages": ["fr"] } to null
    When the admin removes "editor@curiouslearning.org"
    Then the access should have changed from { "role": "user", "reviewLanguages": [] } to null

  Scenario: What a removal takes away is what the person had when it was stored (review of #178)
    Given the admin adds "r@example.org" as an "asset-reviewer" reviewing ["fr"]
    And another admin has "r@example.org" review ["es"] right after the next read
    When the admin removes "r@example.org"
    Then the access should have changed from { "role": "asset-reviewer", "reviewLanguages": ["es"] } to null
