Feature: AI pre-fill lands as a draft (Git Issue #120)
  A gameplay document version written with a bearer credential (an MCP tool, or REST with a token) is a draft: checked
  like any save, never live, never served. A signed-in editor accepts it (a new live version is stored from it, checked
  again) or discards it. Through the service over the mock repository; the app "Garden" has one schema version
  (revision 1, active) with a required "title" and an optional "letter" referencing a grapheme, and the document
  "Levels" in "en" whose live version has the title "Live".

  Background:
    Given the app "Garden" with the document "Levels" titled "Live"

  Scenario: A token's data change is a pending draft: the served document and the live version stay
    When a token changes "Levels" to the title "From AI"
    Then the answer's version should be a "pending" draft, not live and not served
    And the document "Levels" should list 1 pending draft, for revision 1
    And the public document of "Levels" should have the title "Live"
    And the live version of "Levels" should have the title "Live"

  Scenario: A session's data change is live, as before
    When an editor with a session changes "Levels" to the title "By hand"
    Then the answer's version should be live and served
    And the public document of "Levels" should have the title "By hand"

  Scenario: A token's draft is checked like any save, and a refused one stores nothing
    When a token changes "Levels" to a document without a title
    Then it should fail with the code "CONTENT_INVALID"
    And the document "Levels" should list 0 pending drafts

  Scenario: A token's new document is a proposed document: drafts only, no content, not served, not listed by default
    When a token creates the document "Story" titled "From AI"
    Then the answer's version should be a "pending" draft, not live and not served
    And the answer should show the title "From AI"
    And the answer should be a proposed document with the public status "missing-version"
    And the public document of "Story" should fail with the code "CONTENT_VERSION_MISSING"
    And the contents of the app should be "Levels"
    And the contents of the app with the proposed documents should be "Levels, Story (proposed)"
    And the app should count 1 content
    And the active schema version should have no blocking content
    When the document "Story" is read without asking for its draft
    Then it should fail as not found

  Scenario: A token's new document takes a name no document and no other proposed document has
    Given a token creates the document "Story" titled "From AI"
    When a token creates the document "Story" titled "Again"
    Then it should fail as a conflict
    When a token creates the document "Levels" titled "Again"
    Then it should fail as a conflict

  Scenario: A token builds on its proposed document; an editor who discards its draft leaves nothing
    Given a token creates the document "Story" titled "First idea"
    When a token changes "Story" to the title "Second idea"
    Then the answer should be a proposed document with the public status "missing-version"
    And the versions of "Story" should be "pending draft, superseded draft"
    And the document "Story" read for its draft should show the title "Second idea"
    When an editor discards the pending draft of "Story"
    Then the contents of the app with the proposed documents should be "Levels"
    And the public document of "Story" should fail as not found

  Scenario: A token's re-resolve is a pending draft
    When a token re-resolves "Levels"
    Then the answer's version should be a "pending" draft, not live and not served
    And the answer's version should have the source "re-resolve"

  Scenario: A newer draft of a token supersedes its earlier one
    Given a token changes "Levels" to the title "First idea"
    When a token changes "Levels" to the title "Second idea"
    Then the document "Levels" should list 1 pending draft, for revision 1
    And the versions of "Levels" should be "pending draft, superseded draft, live"

  Scenario: A token may rename a document, but not move it to another language, delete it while it is served, or write to a legacy app
    When a token renames "Levels" to "Levels 2"
    Then the document "Levels 2" should exist
    When a token moves "Levels 2" to "fr"
    Then it should fail as forbidden
    When a token deletes "Levels 2"
    Then it should fail as forbidden
    And the document "Levels 2" should exist
    When a token writes data to a document of a legacy app
    Then it should fail as forbidden

  Scenario: A token may not delete a document served as legacy (stored before versioning): it is served too
    Given the unversioned document "Old" titled "Stored"
    When a token deletes "Old"
    Then it should fail as forbidden
    And the document "Old" should exist
    And the public document of "Old" should have the title "Stored"

  Scenario: A token's data change of a document served as legacy adopts nothing: a draft of what it sent
    Given the unversioned document "Old" titled "Stored"
    When a token changes "Old" to the title "From AI"
    Then the answer's version should be a "pending" draft, not live and not served
    And the versions of "Old" should be "pending draft"
    And the document "Old" should have the public status "legacy"
    And the public document of "Old" should have the title "Stored"

  Scenario: A token's re-resolve of a document served as legacy adopts nothing: a draft of its stored document
    Given the unversioned document "Old" titled "Stored"
    When a token re-resolves "Old"
    Then the answer's version should be a "pending" draft, not live and not served
    And the answer's version should have the source "re-resolve"
    And the document "Old" read for its draft should show the title "Stored"
    And the versions of "Old" should be "pending draft"
    And the document "Old" should have the public status "legacy"

  Scenario: A token's rename of a document served as legacy adopts nothing
    Given the unversioned document "Old" titled "Stored"
    When a token renames "Old" to "Older"
    Then the versions of "Older" should be ""
    And the document "Older" should have the public status "legacy"

  Scenario: A token's writes over the previous release's edit adopt nothing, and the edit stays to be seen
    Given the previous release edited "Levels" to the title "Old edit"
    When a token changes "Levels" to the title "From AI"
    Then the versions of "Levels" should be "pending draft, live"
    And the document "Levels" should show the previous release's edit
    When a token renames "Levels" to "Levels 2"
    Then the versions of "Levels 2" should be "pending draft, live"
    And the document "Levels 2" should show the previous release's edit
    When a token re-resolves "Levels 2"
    Then the answer's version should have the source "re-resolve"
    And the document "Levels 2" read for its draft should show the title "Old edit"
    And the versions of "Levels 2" should be "pending draft, superseded draft, live"
    And the document "Levels 2" should show the previous release's edit

  Scenario: A token may delete its proposed document
    Given a token creates the document "Story" titled "From AI"
    When a token deletes "Story"
    Then the document "Story" should not exist

  Scenario: An editor accepts a draft: it is checked again and stored as the live version, and the draft is marked
    Given a token changes "Levels" to the title "From AI"
    When an editor accepts the pending draft of "Levels"
    Then the answer's version should be live and served
    And the answer's version should have the source "accepted", based on the draft
    And the public document of "Levels" should have the title "From AI"
    And the document "Levels" should list 0 pending drafts
    And the draft of "Levels" should be "accepted" by the editor

  Scenario: An editor accepts a token's new document: it becomes a content, served
    Given a token creates the document "Story" titled "From AI"
    When an editor accepts the pending draft of "Story"
    Then the answer's version should be live and served
    And the public document of "Story" should have the title "From AI"
    And the contents of the app should be "Levels, Story"
    And the versions of "Story" should be "accepted draft, live"

  Scenario: An editor discards a draft: nothing else changes
    Given a token changes "Levels" to the title "From AI"
    When an editor discards the pending draft of "Levels"
    Then the answer should be a "discarded" draft
    And the draft of "Levels" should be "discarded" by the editor
    And the public document of "Levels" should have the title "Live"

  Scenario: Only a pending draft can be accepted or discarded
    Given a token changes "Levels" to the title "From AI"
    And an editor discards the pending draft of "Levels"
    When an editor accepts the discarded draft of "Levels"
    Then it should fail as a conflict
    When an editor discards the discarded draft of "Levels"
    Then it should fail as a conflict
    When an editor accepts the live version of "Levels"
    Then it should fail as a conflict

  Scenario: A draft whose letter is gone since is refused on accept, and nothing changes
    Given a token changes "Levels" to the title "With a letter" and the letter "a"
    And the letter "a" is deleted
    When an editor accepts the pending draft of "Levels"
    Then it should fail with the code "CONTENT_INVALID"
    And the document "Levels" should list 1 pending draft, for revision 1
    And the public document of "Levels" should have the title "Live"

  Scenario: A document with drafts shows them; the draft is read on request
    Given a token changes "Levels" to the title "From AI"
    Then the document "Levels" read for its draft should show the title "From AI"
    And the document "Levels" should show the title "Live"
    When the document "Levels" is read for a draft of revision 1 after it is discarded
    Then it should fail as not found
