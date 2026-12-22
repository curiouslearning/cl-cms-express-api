Feature: Create a language version of a gameplay document from the library (Git Issue #55, R-57)
  An editor names a source document, a target language and optionally a name. The source's live version for the schema
  version is copied and each reference is filled with the target language's matching item (or the caller's choice).
  When every reference is filled, the copy is checked like any save and stored as a pending draft of the target
  language's document with that name (a proposed document when there is none), whoever asks: nothing is served until a
  person accepts it (R-56). Otherwise nothing is stored and the answer lists what is missing, counted per kind, and
  what needs a choice (a key with a collision suffix, or a slug several target items share), with its candidates. The
  answer lists every filled reference with both texts, so a reviewer can check each pairing.

  Through the service over the mock repository. The app "Garden" has one schema version (revision 1, active): a
  required "title", an optional "letter" (a grapheme) and optional "words" (a list of words). The fake library has
  the English letter "a" and words "cat", "dog", "sun", "bat"; its French matches are the letter "a" and the words
  "cat" and "dog" (not "sun"); the English "bat" needs a choice between the French "bat" and "bat-2". The English document "Levels" has the title "Live", the letter "a" and the words "cat", "dog".

  Background:
    Given the app "Garden" with the English document "Levels" using the letter "a" and the words "cat, dog"

  Scenario: Everything matches: a pending draft of a new proposed document in the target language, with the target items
    When an editor with a session creates the "fr" version of "Levels"
    Then the answer should count 3 references, 3 filled and none missing, ready
    And the answer should name no pending draft and supersede none
    And the answer's content should be a proposed document "Levels" in "fr"
    And its version should be a "pending" draft with the source "generated", created by "editor@curiouslearning.org"
    And its document should have the title "Live", the letter "fr:a" and the words "fr:cat, fr:dog"
    And the public document of the "fr" "Levels" should fail with the code "CONTENT_VERSION_MISSING"
    And the English "Levels" should be unchanged

  Scenario: The answer lists every filled reference with its source and target text
    When an editor with a session creates the "fr" version of "Levels" as a dry run
    Then the filled references should be "/letter grapheme a → a, /words/0 word cat → cat, /words/1 word dog → dog"

  Scenario: A reference that needs a choice is listed with its candidates, and nothing is stored
    Given the English document "Levels" now uses the words "cat, bat"
    When an editor with a session creates the "fr" version of "Levels"
    Then the answer should count 3 references, 2 filled and none missing, not ready
    And the references needing a choice should be "/words/1 word bat among fr:bat, fr:bat-2"
    And the answer should have no content
    And the app should have no "fr" document, proposed or not

  Scenario: The caller's choice resolves a reference that needs one, and is listed as chosen
    Given the English document "Levels" now uses the words "cat, bat"
    When an editor with a session creates the "fr" version of "Levels" choosing "fr:bat-2" for the word "bat"
    Then the answer should count 3 references, 3 filled and none missing, ready
    And the filled references should be "/letter grapheme a → a, /words/0 word cat → cat, /words/1 word bat → bat-2 (chosen)"
    And its document should have the title "Live", the letter "fr:a" and the words "fr:cat, fr:bat-2"

  Scenario: A token's request is a draft too
    When a token creates the "fr" version of "Levels"
    Then its version should be a "pending" draft with the source "generated", created by "editor@curiouslearning.org"

  Scenario: A check names the target's draft waiting for review, which creating replaces and names
    Given the French document "Levels" titled "Bonjour"
    And a token leaves a draft of the French "Levels" titled "Earlier idea"
    When an editor with a session creates the "fr" version of "Levels" as a dry run
    Then the answer's pending draft should be the French "Levels"'s, written by "editor@curiouslearning.org" with the source "editor"
    And the answer should supersede no draft
    When an editor with a session creates the "fr" version of "Levels"
    Then the answer should supersede the pending draft it named before

  Scenario: An existing target document gets the draft, superseding its pending one; what it is served does not change
    Given the French document "Levels" titled "Bonjour"
    And a token leaves a draft of the French "Levels" titled "Earlier idea"
    When an editor with a session creates the "fr" version of "Levels"
    Then the answer's content should be the French document "Levels", not proposed
    And the answer's content should list its pending draft with the source "generated"
    And the versions of the French "Levels" should be "pending draft, superseded draft, live"
    And the public document of the "fr" "Levels" should have the title "Bonjour"

  Scenario: An existing proposed document of that name in the target language gets the draft
    Given a token proposes the French document "Levels" titled "First idea"
    When an editor with a session creates the "fr" version of "Levels" as a dry run
    Then the answer's pending draft should be the French "Levels"'s, written by "editor@curiouslearning.org" with the source "editor"
    When an editor with a session creates the "fr" version of "Levels"
    Then the answer should supersede the pending draft it named before
    And the answer's content should be a proposed document "Levels" in "fr"
    And the answer's content should list its pending draft with the source "generated"
    And the versions of the French "Levels" should be "pending draft, superseded draft"

  Scenario: Another name for the target document
    When an editor with a session creates the "fr" version of "Levels" named "Niveaux"
    Then the answer's content should be a proposed document "Niveaux" in "fr"

  Scenario: A reference with no match is listed by place, kind and source text, counted per kind, and nothing is stored
    Given the English document "Levels" now uses the words "cat, sun, sun"
    When an editor with a session creates the "fr" version of "Levels"
    Then the answer should count 4 references, 2 filled and 2 missing, not ready
    And the missing references should be "/words/1 word sun, /words/2 word sun"
    And the missing count per kind should be grapheme 0, word 2, sound 0, syllable 0, sentence 0
    And the answer should name no pending draft and supersede none
    And the answer should have no content
    And the app should have no "fr" document, proposed or not

  Scenario: A dry run answers the same and stores nothing
    When an editor with a session creates the "fr" version of "Levels" as a dry run
    Then the answer should count 3 references, 3 filled and none missing, ready
    And the answer should have no content
    And the app should have no "fr" document, proposed or not

  Scenario: A choice fills a reference that has no match
    Given the English document "Levels" now uses the words "cat, sun"
    When an editor with a session creates the "fr" version of "Levels" choosing "fr:dog" for the word "sun"
    Then the answer should count 3 references, 3 filled and none missing, ready
    And its document should have the title "Live", the letter "fr:a" and the words "fr:cat, fr:dog"

  Scenario: A choice of an item that is not in the target language is refused as a save is, and nothing is stored
    When an editor with a session creates the "fr" version of "Levels" choosing "en:dog" for the word "dog"
    Then it should fail with the code "CONTENT_INVALID"
    And the app should have no "fr" document, proposed or not

  Scenario: A document without references is copied as it is
    Given the English document "Intro" titled "Welcome"
    When an editor with a session creates the "fr" version of "Intro"
    Then the answer should count 0 references, 0 filled and none missing, ready
    And its document should have the title "Welcome"

  Scenario Outline: <case> is refused as invalid
    When an editor with a session creates the "<lang>" version of "Levels"
    Then it should fail as invalid

    Examples:
      | case                       | lang |
      | The source's own language  | en   |
      | An unknown language        | xx   |

  Scenario: A source without a live version (stored before versioning) has nothing to copy
    When an editor with a session creates the "fr" version of "an unversioned"
    Then it should fail with the code "CONTENT_VERSION_MISSING"

  Scenario: A proposed document is not a document of the app, so it cannot be a source
    When an editor with a session creates the "fr" version of "a proposed"
    Then it should fail as not found
