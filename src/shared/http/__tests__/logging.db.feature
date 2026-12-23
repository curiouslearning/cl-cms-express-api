Feature: A failed Postgres query is logged without its values (Git Issue #149)
  What reaches the error handler from a failed query is the query builder's error around the pg driver's error. The
  builder's message quotes the statement and its parameters, and the driver's message can quote a value, so the log
  keeps only their name and codes. This runs on a real Postgres, so the error has the shape the driver really gives.

  Scenario: A query whose parameter is not a UUID is logged by its name and SQLSTATE code, without the parameter
    When a query with the parameter "alice@example.org" read as a UUID fails on Postgres
    Then its log fields should name "DrizzleQueryError" with the SQLSTATE code "22P02"
    And its log fields should not contain "alice@example.org"
