Feature: Cloudflare CDN purger
  After a publish or rollback the CMS asks Cloudflare to purge the files it wrote, by full URL (Git Issue #49). It is
  switched off until the zone id, the token and the public content base are all set. No request here leaves the
  process: the HTTP function is a fake.

  Scenario Outline: Without "<setting>" nothing is called
    Given a purger without the setting "<setting>"
    When it purges 2 files
    Then the purge should succeed
    And Cloudflare should not have been called

    Examples:
      | setting       |
      | zoneId        |
      | token         |
      | publicBaseUrl |

  Scenario Outline: One warning at start-up when only "<set>" of the two Cloudflare settings is set
    Given a purger without the setting "<missing>"
    When it purges 2 files
    And it purges 2 files
    Then the purge should succeed
    And Cloudflare should not have been called
    And one warning should say that the purge is off because "<name>" is not set
    And no warning should contain the token

    Examples:
      | set    | missing | name                         |
      | token  | zoneId  | CLOUDFLARE_ZONE_ID           |
      | zoneId | token   | CLOUDFLARE_CACHE_PURGE_TOKEN |

  Scenario Outline: No warning with <case>
    Given <case>
    When it purges 2 files
    Then there should be no warning

    Examples:
      | case                                              |
      | a configured purger                               |
      | a purger with neither Cloudflare setting          |

  Scenario: The written files are purged by their public URLs
    Given a configured purger
    When it purges the files:
      | path                        |
      | static/v2/index.json        |
      | static/v2/languages/es.json |
    Then the purge should succeed
    And Cloudflare should have been asked once, with the token, to purge:
      | url                                                     |
      | https://content.example.org/static/v2/index.json        |
      | https://content.example.org/static/v2/languages/es.json |

  Scenario Outline: <files> files go in requests of at most 100
    Given a configured purger
    When it purges <files> files
    Then the purge should succeed
    And the requests should have carried "<sizes>" URLs, each file once and in order

    Examples:
      | files | sizes       |
      | 100   | 100         |
      | 101   | 100, 1      |
      | 250   | 100, 100, 50 |

  Scenario: A refused request ends the purge
    Given a configured purger
    And Cloudflare answers request 2 with the status 400 and the error 1012
    When it purges 250 files
    Then the purge should fail with "Cloudflare purge: request 2 of 3: status 400, error codes 1012"
    And Cloudflare should have been called 2 times
    And the failure should not contain the token

  Scenario Outline: An answer that is not a success fails the purge (<status> <body>)
    Given a configured purger
    And Cloudflare answers request 1 with the status <status> and the body '<body>'
    When it purges 2 files
    Then the purge should fail with "Cloudflare purge: request 1 of 1: status <status>"

    Examples:
      | status | body              |
      | 500    | <html>oops</html> |
      | 200    | {"success":false} |
      | 200    | {}                |

  Scenario: No answer in time fails the purge, without a retry
    Given a configured purger with a 10 ms limit
    And Cloudflare does not answer
    When it purges 250 files
    Then the purge should fail with "Cloudflare purge: request 1 of 3: no answer in time"
    And Cloudflare should have been called 1 times

  Scenario: An HTTP failure never carries the token into the error
    Given a configured purger
    And the HTTP function fails with a message naming the token
    When it purges 2 files
    Then the purge should fail with "Cloudflare purge: request 1 of 1: the request failed"
    And the failure should not contain the token
