Feature: authenticate turns a bearer header into a tool context

  Scenario: A principal becomes a context carrying the public base and the lowercased owner key
    Given a resolver that answers an "edit" token "tok-1" owned by "Admin@Example.ORG"
    When I authenticate with the public base "https://api.example.org"
    Then the context should have token id "tok-1", permission "edit", publicBase "https://api.example.org" and owner key "admin@example.org"

  Scenario: A resolver that answers nothing refuses the request
    Given a resolver that answers nothing
    When I authenticate with the public base "https://api.example.org"
    Then there should be no context
