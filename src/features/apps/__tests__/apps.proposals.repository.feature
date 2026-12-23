Feature: Schema proposals repository contract (Git Issue #119)
  Every SchemaProposalsRepository implementation (the mock and Postgres) behaves the same. An app has at most one
  proposal: the schema the newest engine upload carried. Times are on 2026-12-21 (UTC).

  Background:
    Given an empty schema proposals repository

  Scenario: A proposal is stored and found by its app
    When upload "item-1" of engine "ftm" proposes schema "1.1.0" for app "app-a" by "dev@curiouslearning.org" at 10:00
    Then app "app-a" should have the proposal of upload "item-1" of engine "ftm" with schema "1.1.0" by "dev@curiouslearning.org" at 10:00
    And app "app-b" should have no proposal

  Scenario: A newer proposal replaces the one before
    When upload "item-1" of engine "ftm" proposes schema "1.1.0" for app "app-a" by "dev@curiouslearning.org" at 10:00
    And upload "item-2" of engine "ftm" proposes schema "1.2.0" for app "app-a" by "editor@curiouslearning.org" at 11:00
    Then app "app-a" should have the proposal of upload "item-2" of engine "ftm" with schema "1.2.0" by "editor@curiouslearning.org" at 11:00

  Scenario: Removing answers whether there was one
    When upload "item-1" of engine "ftm" proposes schema "1.1.0" for app "app-a" by "dev@curiouslearning.org" at 10:00
    And I remove the proposal of app "app-a"
    Then the removal should answer true
    And app "app-a" should have no proposal
    When I remove the proposal of app "app-a"
    Then the removal should answer false

  Scenario: Removing a named upload's proposal removes only that one
    When upload "item-1" of engine "ftm" proposes schema "1.1.0" for app "app-a" by "dev@curiouslearning.org" at 10:00
    And I remove the proposal of upload "item-2" of app "app-a"
    Then the removal should answer false
    And app "app-a" should have the proposal of upload "item-1" of engine "ftm" with schema "1.1.0" by "dev@curiouslearning.org" at 10:00
    When I remove the proposal of upload "item-1" of app "app-a"
    Then the removal should answer true
    And app "app-a" should have no proposal

  Scenario: Returned records are copies
    When upload "item-1" of engine "ftm" proposes schema "1.1.0" for app "app-a" by "dev@curiouslearning.org" at 10:00
    And I change the definition of a returned proposal of app "app-a"
    Then app "app-a" should have the proposal of upload "item-1" of engine "ftm" with schema "1.1.0" by "dev@curiouslearning.org" at 10:00
