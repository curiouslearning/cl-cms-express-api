Feature: The previous image's manifests are in Production (#122, expand/contract)
  Migration 0038 adds the state with the default `production`: every manifest stored before it, and every manifest the
  previous image stores (it does not know the column), is in Production, so what it publishes keeps shipping.

  Scenario: A manifest stored without a state is in Production
    Given a fresh database
    When a manifest is stored without a state, as the previous image stores one
    Then its state should be "production"
    And storing a manifest in the state "live" should be refused by the database
