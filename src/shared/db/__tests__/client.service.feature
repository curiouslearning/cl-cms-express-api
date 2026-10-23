Feature: Opening the database by URL or through the Cloud SQL connector (spec 013)
  Deployed environments reach Cloud SQL through Google's connector with IAM database authentication; local development
  keeps DATABASE_URL. The connector is a fake here: nothing reaches Google.

  Scenario: A Cloud SQL target asks the connector for IAM options of its instance
    Given a fake Cloud SQL connector
    When I open the Cloud SQL instance "cl-cms-test:us-central1:cl-cms-test-pg" as "cl-cms-api-runtime@cl-cms-test.iam" on database "cms" over "PUBLIC"
    Then the connector should have been asked once for "cl-cms-test:us-central1:cl-cms-test-pg" with IAM auth over "PUBLIC"
    And the connector should still be open

  Scenario: The IP type is passed on
    Given a fake Cloud SQL connector
    When I open the Cloud SQL instance "p:r:i" as "sa@p.iam" on database "cms" over "PRIVATE"
    Then the connector should have been asked once for "p:r:i" with IAM auth over "PRIVATE"

  Scenario: Closing the database closes the connector too
    Given a fake Cloud SQL connector
    When I open the Cloud SQL instance "p:r:i" as "sa@p.iam" on database "cms" over "PUBLIC"
    And I close the database
    Then the connector should be closed

  Scenario: A connector that cannot reach the instance fails the open, naming the instance, and is closed
    Given a fake Cloud SQL connector that fails with "Permission denied: cloudsql.instances.get"
    When I open the Cloud SQL instance "p:r:missing" as "sa@p.iam" on database "cms" over "PUBLIC"
    Then opening should fail mentioning "p:r:missing" and "Permission denied"
    And the connector should be closed

  Scenario: A DATABASE_URL target never creates a connector
    Given a fake Cloud SQL connector
    When I open the database URL "postgres://cms:cms@127.0.0.1:1/cms"
    Then no connector should have been created

  Scenario: A Cloud SQL connection that fails is retried once, then the query fails (spec 013 T008)
    Given a fake Cloud SQL connector
    When I open the Cloud SQL instance "p:r:i" as "sa@p.iam" on database "cms" over "PUBLIC"
    And I query the database
    Then the query should fail
    And the connector should have handed out 2 sockets
    And 1 warning "database connection failed, retrying once" should have been logged

  Scenario: A DATABASE_URL connection is not retried
    Given a fake Cloud SQL connector
    When I open the database URL "postgres://cms:cms@127.0.0.1:1/cms"
    And I query the database
    Then the query should fail
    And 0 warnings "database connection failed, retrying once" should have been logged

  Scenario: The shutdown's close step closes the database, and no database is fine (spec 015 T006)
    Given a fake Cloud SQL connector
    When I open the Cloud SQL instance "p:r:i" as "sa@p.iam" on database "cms" over "PUBLIC"
    And the shutdown's close step for it runs
    Then the connector should be closed
    And the shutdown's close step without a database should resolve
