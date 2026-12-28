Feature: Media drafts: a token's picture or recording waits for a person (Git Issue #83, R-58)
  A picture or recording written with a token is a media draft: its file is stored under the asset's `drafts/` folder,
  which no row points at, so nothing serves it. A person signed in with a session accepts it (in one unit the draft is
  marked accepted, the asset's row points at the draft's file and its registry entry follows; a recording is then the
  next version and the one served before is kept, Git Issue #39; a picture's file served before is removed) or discards it (its file is removed). The HTTP and tool wiring is in the API and MCP features.

  Background:
    Given a media drafts service with the word "w1" serving "words/w1/audio.mp3"

  Scenario: A token's recording is stored as a pending draft; the word still serves its own file
    When "ai@example.org" proposes an "audio/mpeg" recording for the word "w1"
    Then the draft should be "pending", created by "ai@example.org", for the "audio" of the word "w1"
    And the draft's file should be stored under "words/w1/drafts/"
    And the word "w1" should serve "words/w1/audio.mp3"

  Scenario Outline: A file the asset would refuse is refused as a draft too, and nothing is stored
    When "ai@example.org" proposes <file> for the word "w1"
    Then the proposal should be refused with <status>
    And no draft file should be stored

    Examples:
      | file                                | status |
      | an "audio/mpeg" recording of 0 bytes | 400    |
      | a "text/plain" recording             | 415    |
      | an "audio/wav" file with mp3 bytes   | 415    |

  Scenario: A newer draft of the same field supersedes the earlier one and removes its file
    Given "ai@example.org" proposed an "audio/mpeg" recording for the word "w1"
    When "ai@example.org" proposes an "audio/wav" recording for the word "w1"
    Then the earlier draft should be "superseded" and its file removed
    And the word "w1" should have 1 pending draft

  Scenario: Accepting makes the draft's file the word's next version, by its sender, and keeps the recording it served
    Given "ai@example.org" proposed an "audio/mpeg" recording for the word "w1"
    When "ed@example.org" accepts the draft
    Then the draft should be "accepted", reviewed by "ed@example.org"
    And the word "w1" should serve the draft's file
    And the registry entry of "w1" should have been touched once
    And the versions of the word "w1" should be:
      | version | current | uploadedBy     | file                |
      | 2       | true    | ai@example.org | the draft's         |
      | 1       | false   |                | words/w1/audio.mp3  |

  Scenario: Accepting a picture removes the file served before; it is no version
    Given "ai@example.org" sent a picture as a draft of the word "w1"
    When "ed@example.org" accepts the draft
    Then the word "w1" should serve the draft's file
    And "words/w1/audio.mp3" should be removed from the store
    And the word "w1" should have no versions

  Scenario: A registry write that fails undoes the accept: the draft stays pending and the word unchanged
    Given "ai@example.org" proposed an "audio/mpeg" recording for the word "w1"
    And the registry fails to write
    When "ed@example.org" tries to accept the draft
    Then it should be refused with the registry's error
    And the draft should be "pending", not reviewed
    And the word "w1" should serve "words/w1/audio.mp3"
    And the versions of the word "w1" should be:
      | version | current | uploadedBy | file               |
      | 1       | true    |            | words/w1/audio.mp3 |

  Scenario: An asset deleted since the draft was written cannot take it
    Given "ai@example.org" proposed an "audio/mpeg" recording for the word "w1"
    And the word "w1" is deleted
    When "ed@example.org" tries to accept the draft
    Then it should be refused with 404
    And the draft should be "pending", not reviewed

  Scenario: Discarding removes the draft's file; the word keeps its own
    Given "ai@example.org" proposed an "audio/mpeg" recording for the word "w1"
    When "ed@example.org" discards the draft
    Then the draft should be "discarded", reviewed by "ed@example.org"
    And the draft's file should be removed from the store
    And the word "w1" should serve "words/w1/audio.mp3"

  Scenario Outline: A draft that is no longer pending cannot be <action> again
    Given "ai@example.org" proposed an "audio/mpeg" recording for the word "w1"
    And "ed@example.org" discards the draft
    When "ed@example.org" tries to <verb> the draft
    Then it should be refused with 409

    Examples:
      | action    | verb    |
      | accepted  | accept  |
      | discarded | discard |

  Scenario: Only a pending draft's file can be fetched for review
    Given "ai@example.org" proposed an "audio/mpeg" recording for the word "w1"
    Then the draft's file should be fetched with the type "audio/mpeg"
    When "ed@example.org" discards the draft
    Then fetching the draft's file should be refused with 404

  Scenario: Deleting an asset forgets its drafts and removes their files
    Given "ai@example.org" proposed an "audio/mpeg" recording for the word "w1"
    When the drafts of the word "w1" are forgotten
    Then the word "w1" should have 0 pending drafts
    And the draft's file should be removed from the store

  Scenario: A draft that cannot be recorded leaves no file behind
    Given the drafts table fails to write
    When "ai@example.org" proposes an "audio/mpeg" recording for the word "w1"
    Then it should be refused with the drafts table's error
    And no draft file should be stored

  Scenario: A draft whose commit is in doubt keeps its file: the database may still finish it (Git Issue #39)
    Given the connection is lost while the next draft is committed
    When "ai@example.org" proposes an "audio/mpeg" recording for the word "w1"
    Then it should be refused as the connection was lost
    And 1 draft file should be stored

  Scenario: A draft whose commit is in doubt and did land is pending, with its file (Git Issue #39)
    Given the connection is lost once the next draft is committed
    When "ai@example.org" proposes an "audio/mpeg" recording for the word "w1"
    Then it should be refused as the connection was lost
    And the word "w1" should have 1 pending draft
    And 1 draft file should be stored

  Scenario: A draft written while a person deletes the asset is not left pending
    Given the word "w1" is deleted once its draft is checked
    When "ai@example.org" proposes an "audio/mpeg" recording for the word "w1"
    Then it should be refused with 404
    And no draft file should be stored
