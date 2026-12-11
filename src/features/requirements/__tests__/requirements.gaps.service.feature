Feature: requirements_list_missing on a fake requirements check (spec 086)
  The branches the mock library cannot reach: a book's app key, a warnings rule with nothing short, an item failing in
  two rules of one type, an item failing two checks, complete rules left out, and a language with no app of the game.
  The check of "ftm" book "the-cat" in "sw" has four rules: "letters" (grapheme, 3 short; "a" fails audio and length,
  "b" fails audio), "letters-long" (grapheme, warnings, 0 short; "a" fails length), "words" (word, complete) and
  "sounds" (phoneme, 2 short, nothing failing).

  Background:
    Given the check of "ftm" book "the-cat" in "sw" answers "blocking" with those four rules

  Scenario: Complete rules are left out; per type, each failing item counts once
    Given "sw" has the app "ftm:the-cat", state "on", not visible, with the problem "missing-book-pack"
    When the tool is called with {"engineSlug":"ftm","coreSlug":"the-cat","language":"sw"}
    Then the answer "status" is "blocking"
    And the answer "coreSlug" is "the-cat"
    And the answer "rules" lists the keys "letters,letters-long,sounds"
    And the answer "byType" is [{"assetType":"grapheme","short":3,"missingAudio":2,"failingItems":2},{"assetType":"phoneme","short":2,"missingAudio":0,"failingItems":0}]
    And the answer "rules.1.short" is 0
    And the answer "rules.1.status" is "warnings"
    And the answer "rules.0.failing.0" is {"key":"a","text":"a","failed":[{"type":"audioRequired","severity":"blocking","measured":null},{"type":"maxTextLength","severity":"warning","measured":3}]}
    And the answer "app" is {"appKey":"ftm:the-cat","appId":"ftm:the-cat::sw","state":"on","visible":false,"problems":[{"code":"missing-book-pack","bookSlug":"the-cat"}]}
    And the app was asked for "sw" and "ftm:the-cat"

  Scenario: The cap names the first items and says how many there are
    When the tool is called with {"engineSlug":"ftm","coreSlug":"the-cat","language":"sw","maxItemsPerRule":1}
    Then the answer "rules.0.failing" has 1 item
    And the answer "rules.0.failingTotal" is 2
    And the answer "rules.0.failingTruncated" is true
    And the answer "rules.1.failingTruncated" is false

  Scenario: A language with no app of the game answers app null
    When the tool is called with {"engineSlug":"ftm","coreSlug":"the-cat","language":"sw"}
    Then the answer "app" is null

  Scenario: An engine's own check asks for the engine's app key
    When the tool is called with {"engineSlug":"ftm","language":"sw"}
    Then the app was asked for "sw" and "ftm"
