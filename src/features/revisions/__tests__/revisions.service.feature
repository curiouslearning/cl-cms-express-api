Feature: Publishing the v2 files (spec 032, CLT-209)
  The service takes the publish slot, generates the files from the CMS data, checks every referenced pack and icon,
  writes the language files and then index.json, asks the CDN to clear them and records the revision. The clock reads
  2026-11-20 09:30 UTC; the content bucket holds every referenced file unless a scenario says otherwise.

  Scenario: The first publish is revision 1 (AC13 first publish)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 1 "published" with 1 language and 1 app
    And the bucket file "static/v2/languages/es.json" should have revision 1
    And the bucket file "static/v2/index.json" should have revision 1
    And the bucket index should list "es" and be published at the start time
    And the snapshot should have been loaded for revision 1 at the start time

  Scenario: The next publish counts failed revisions too (AC2, AC13 normal publish)
    Given revisions exist:
      | number | state     |
      | 1      | published |
      | 2      | failed    |
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 3 "published" with 1 language and 1 app
    And the bucket file "static/v2/languages/es.json" should have revision 3
    And the bucket file "static/v2/index.json" should have revision 3

  Scenario: Language files are written first, index.json last, as JSON with a short public cache (AC4)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps                |
      | es   | active | ftm                 |
      | en   | active | ftm, crwp:my-family |
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 1 "published" with 2 languages and 3 apps
    And the content bucket should have been written in order:
      | path                        |
      | static/v2/languages/en.json |
      | static/v2/languages/es.json |
      | static/v2/index.json        |
    And every write should be JSON with a 60-second public cache

  Scenario: A language that is no longer published leaves the index; its old file stays (AC5)
    Given no revision exists
    And the content bucket already holds "static/v2/languages/fr.json" as {"old":true}
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
      | fr   | draft  | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the bucket index should list "es" and be published at the start time
    And the bucket file "static/v2/languages/fr.json" should still be {"old":true}
    And the content bucket should have been written in order:
      | path                        |
      | static/v2/languages/es.json |
      | static/v2/index.json        |

  Scenario: The CDN is asked once, after the writes, to clear what was written (AC7)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then the purger should have been asked once to clear:
      | path                        |
      | static/v2/index.json        |
      | static/v2/languages/en.json |
      | static/v2/languages/es.json |

  Scenario: A failing purger leaves the revision published, with a warning (AC7, AC13 purger failure)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | es   | active | ftm  |
    And the CDN purger fails with "boom"
    When "editor@curiouslearning.org" publishes
    Then the publish should answer revision 1 "published" with 1 language and 1 app
    And the answer and revision 1 should carry the warning "The CDN cache could not be cleared: boom"
    And revision 1 should be "published"

  Scenario: The revision records what was published (AC8)
    Given no revision exists
    And the CMS has the languages:
      | code | status | apps |
      | en   | active | ftm  |
      | es   | active | ftm  |
    When "editor@curiouslearning.org" publishes
    Then revision 1 should be "published"
    And revision 1 should hold the written files as their JSON, by "memory", with no warnings and no error
    And revision 1 should hold the files "static/v2/languages/en.json, static/v2/languages/es.json, static/v2/index.json" with 2 languages and 2 apps

  Scenario: Nothing published and nothing running (AC11)
    Given no revision exists
    Then the status should be:
      """
      { "live": null, "running": null }
      """

  Scenario: The live revision is the newest published one; a recent running publish is reported (AC11, Q-c)
    Given revisions exist:
      | number | state     | startedAt |
      | 1      | published | 09:00     |
      | 2      | failed    | 09:10     |
    And a publish by "admin@curiouslearning.org" has been running since 09:25
    Then the status should be:
      """
      {
        "live": { "number": 1, "state": "published", "startedBy": "editor@curiouslearning.org",
                  "startedAt": "2026-11-20T09:00:00.000Z", "finishedAt": "2026-11-20T09:00:00.000Z",
                  "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [] },
        "running": { "number": 3, "startedBy": "admin@curiouslearning.org", "startedAt": "2026-11-20T09:25:00.000Z",
                     "releasesAt": "2026-11-20T09:35:00.000Z" }
      }
      """

  Scenario: A running publish older than 10 minutes is not reported as running (Q-c)
    Given no revision exists
    And a publish by "admin@curiouslearning.org" has been running since 09:15
    Then the status should be:
      """
      { "live": null, "running": null }
      """
