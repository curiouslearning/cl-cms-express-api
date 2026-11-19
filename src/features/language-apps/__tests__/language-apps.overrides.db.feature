Feature: The database keeps language app overrides valid (spec 029, Postgres only)

  Background:
    Given a fresh database

  Scenario: One row per language and app key
    When I insert the override "en/ftm"
    Then inserting the override "en/ftm" again should fail with SQLSTATE "23505" on "language_app_overrides_lang_code_app_key_pk"
    And inserting the override "es/ftm" should succeed

  Scenario: The state is on, off or removed
    Then inserting the override "en/ftm" with state "removed" should succeed
    And inserting the override "en/crwp:the-cat" with state "paused" should fail with SQLSTATE "23514" on "language_app_overrides_state_check"
