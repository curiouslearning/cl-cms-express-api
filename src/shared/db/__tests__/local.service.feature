Feature: Destructive database tools only touch a local database
  Seeding loads mock data and resetting wipes the schema, so both refuse any DATABASE_URL that is not on this machine.

  Scenario Outline: Local URLs are accepted
    Then the database URL "<url>" should be local

    Examples:
      | url                                           |
      | postgres://cms:cms@localhost:5432/cms         |
      | postgresql://cms:cms@127.0.0.1:5432/cms       |
      | postgres://cms:cms@[::1]:5432/cms             |
      | postgres://cms@localhost/cms?sslmode=disable  |

  Scenario Outline: Anything else is refused
    Then the database URL "<url>" should not be local

    Examples:
      | url                                                                 |
      | postgres://cms:secret@10.0.0.5:5432/cms                             |
      | postgres://cms:secret@db.example.org:5432/cms                       |
      | postgres://cms@postgres:5432/cms                                    |
      | postgres://cms:secret@localhost/cms?host=/cloudsql/proj:region:inst |
      | postgres:///cms                                                     |
      | mysql://cms:cms@localhost:3306/cms                                  |
      | not a url                                                           |

  Scenario: The refusal names the purpose and the target, never the password
    When "db:seed" checks the database URL "postgres://cms:s3cret@db.example.org:5432/cms"
    Then it should fail with a message containing "db:seed only runs against a local database"
    And the message should contain "db.example.org:5432"
    And the message should not contain "s3cret"

  Scenario Outline: A database URL is described without its password
    Then the database URL "<url>" should be described as "<description>"

    Examples:
      | url                                                          | description                                        |
      | postgres://cms:s3cret@localhost:5432/cms                     | database cms on localhost:5432                     |
      | postgres://cms@localhost/cms                                 | database cms on localhost:5432                     |
      | postgres://cms:s3cret@localhost/cms?host=/cloudsql/p:r:i     | database cms on /cloudsql/p:r:i                    |
      | postgres:///                                                 | database (default) on (default host):5432          |
      | not a url                                                    | an unparseable database URL                        |
