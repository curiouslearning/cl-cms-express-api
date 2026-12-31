Feature: Draft previews: a game with the library as it is now (Git Issue #57)
  A draft preview layers the packs of a language's app list, as any preview does, and adds one file worked out at each
  read: the gameplay document with the library as it is then.

  Background:
    Given the English app "ftm" with its engine and language packs
    And its documents "Letters" and "Words"

  Scenario: The game starts with a document of the preview itself
    When a draft preview of "ftm" in "en" is created
    Then its entry query should be "?cr_lang=en&content=%2Fapi%2Fpreviews%2F{token}%2Fcms-draft%2Fcontent.json"
    And it should play "Letters" and offer "Letters, Words"
    And its packs should be "core, lang-en", the versions of the app list

  Scenario: The document is read again at every read, until the link expires
    Given a draft preview of "ftm" in "en" playing "Words"
    Then its document should be "Words, library state 1"
    When the library changes
    Then its document should be "Words, library state 2"
    When 30 minutes pass
    Then its document should be refused as not found

  Scenario: A preview of an uploaded pack has no document
    Given a preview of the uploaded English pack
    Then it should have no document

  Scenario: A game of a book needs its book's pack
    Given the English app "ftm:the-cat" without its book's pack
    When a draft preview of "ftm:the-cat" in "en" is created
    Then it should be refused with 409, mentioning "book"

  Scenario Outline: What cannot be played is refused with the reason
    Given <state>
    When a draft preview of "<app>" in "<lang>" is created
    Then it should be refused with <status>, mentioning "<reason>"

    Examples:
      | state                          | app  | lang | status | reason          |
      | nothing else                   | ftm  | xx   | 404    | xx              |
      | nothing else                   | crwp | en   | 404    | crwp            |
      | the app has no engine pack     | ftm  | en   | 409    | engine          |
      | the pinned language pack is gone | ftm | en  | 409    | language        |
      | the app has no document        | ftm  | en   | 409    | gameplay data   |
      | no reference resolves          | ftm  | en   | 422    | "Letters"       |

  Scenario: A document of another game or language cannot be played
    When a draft preview of "ftm" in "en" is created with a document it does not list
    Then it should be refused with 404, mentioning "gameplay document"

  Scenario: A document that cannot be resolved does not hide the next one
    Given the document "Letters" has a reference that does not resolve
    When a draft preview of "ftm" in "en" is created
    Then it should play "Words" and offer "Letters, Words"

  Scenario: The storage stand-in works only where the browser refuses the real storage
    When the stand-in runs in a page whose storage is refused
    Then the page can store, count, read back and remove a value
    When the stand-in runs in a page whose storage works
    Then the page keeps its own storage
