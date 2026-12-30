Feature: Assigning a review and answering its checklist (Git Issue #62, R-65)
  An editor assigns a range of one kind of asset to a person by a date. The person answers Yes, Problem or Skip on each
  asset's text and recordings; Yes and Problem set the review state the library shows (R-61).

  Background:
    Given it is "2026-12-30T10:00:00Z"
    And the language "sw", "Swahili", with the words "w1 w2 w3 w4 w5", all recorded but "w4"
    And the letter "g1" with the recorded sounds "s1 s3" and the unrecorded sound "s2"
    And the editors "ann" and "bob"

  # Creating and changing (T003)

  Scenario: A range of the library's order becomes an assignment, and what is added later does not join it
    When words 2 to 4 of "sw" are assigned to "ann" with the checklist "text"
    Then the assignment should hold "w2, w3, w4"
    And its title should be "Swahili words 2–4"
    And it should be due "2027-01-15", made by "ed@example.org"
    When the word "w3b" is added after "w3"
    Then the assignment should hold "w2, w3, w4"

  Scenario: The checklist says what is asked, and an item without a recording is asked about its text or left out
    When words 3 to 5 of "sw" are assigned to "ann" with the checklist "text-audio"
    Then the assignment should hold "w3, w3/-, w4, w5, w5/-"
    And 0 items should be left out
    When words 3 to 5 of "sw" are assigned to "ann" with the checklist "audio"
    Then the assignment should hold "w3/-, w5/-"
    And 1 item should be left out

  Scenario: A letter is asked about each of its recorded sounds
    When letters 1 to 1 of "sw" are assigned to "ann" with the checklist "text-audio"
    Then the assignment should hold "g1, g1/s1, g1/s3"

  Scenario: The range is of the assets in the review state asked for, and ends with them
    Given "w1" and "w5" are the words with a problem
    When words 1 to 100 of "sw" in the state "problemFound" are assigned to "ann" with the checklist "text"
    Then the assignment should hold "w1, w5"
    And its title should be "Swahili words 1–2 (problem found)"

  Scenario: The assets that changed since their review can be asked for alone, and the title says so
    Given "w2" and "w5" are the words that changed since their review
    When words 1 to 100 of "sw" in the state "changed" are assigned to "ann" with the checklist "text"
    Then the assignment should hold "w2, w5"
    And its title should be "Swahili words 1–2 (changed since review)"

  Scenario: A title given is kept, a blank one is made
    When words 1 to 1 of "sw" are assigned to "ann" with the title "  First words "
    Then its title should be "First words"
    When words 1 to 1 of "sw" are assigned to "ann" with the title " "
    Then its title should be "Swahili words 1–1"

  Scenario Outline: What cannot be assigned is refused, and nothing is stored
    When a review is assigned with <change>
    Then it should be refused with <status> naming "<field>"
    And there should be no assignment

    Examples:
      | change                           | status | field             |
      | words 6 to 9                     | 400    | selection         |
      | words 4 to 4, audio only         | 400    | selection         |
      | words 5 to 4                     | 400    | selection.to      |
      | words 1 to 501                   | 400    | selection.to      |
      | words 0 to 4                     | 400    | selection.from    |
      | a due date of yesterday          | 400    | dueOn             |
      | the reviewer "con"               | 400    | reviewerId        |
      | the reviewer by email "con"      | 400    | reviewerEmail     |
      | the reviewer "nobody"            | 400    | reviewerId        |
      | the language "xx"                | 404    |                   |
      | a language deleted meanwhile     | 404    |                   |

  Scenario: Today is not too late, and a reviewer can be named by email in any case
    When a review is assigned with a due date of today
    Then it should be stored
    When a review is assigned with the reviewer by email "ANN"
    Then it should be stored

  Scenario: Changing the title, the date and the reviewer keeps the checks and the answers
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text"
    And the check "w1" was answered
    When the title is changed to "Verbs", the date to "2027-02-01" and the reviewer to "bob"
    Then its title should be "Verbs"
    And it should be due "2027-02-01", made by "ed@example.org"
    And its reviewer should be "bob", who can review
    And 1 of 2 items should be done

  Scenario Outline: A change that cannot be made is refused, and stores nothing
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text"
    When the assignment is changed with <change>
    Then it should be refused with <status> naming "<field>"
    And its title should be "Swahili words 1–2"

    Examples:
      | change                                         | status | field      |
      | {"title":"New","dueOn":"2026-12-29"}           | 400    | dueOn      |
      | {"title":"New","reviewerId":"con"}             | 400    | reviewerId |
      | {}                                             | 400    |            |

  Scenario: An overdue assignment is renamed without a new date, and one of someone who left without a new person
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text"
    And it is "2027-01-16T00:00:00Z"
    And "ann" is no longer an editor
    When the assignment is changed with {"title":"New","dueOn":"2027-01-15","reviewerId":"ann"}
    Then its title should be "New"

  Scenario: Cancelling stops an assignment, once
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text"
    When the assignment is changed with {"cancelled":true}
    Then it should be "cancelled"
    When the assignment is changed with {"cancelled":true}
    Then it should be refused with 409
    When the assignment is changed with {"title":"New"}
    Then it should be refused with 409
    When an assignment that does not exist is changed
    Then it should be refused with 404

  Scenario: A done assignment is not cancelled, and a request that asks for it changes nothing else
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    And the check "w1" was answered
    When the assignment is changed with {"title":"New","cancelled":true}
    Then it should be refused with 409
    And the refusal should say "is done"
    And it should be "done"
    And its title should be "Swahili words 1–1"

  Scenario: A request that cancels a done assignment and has a due date that passed is refused for the date first
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    And the check "w1" was answered
    When the assignment is changed with {"dueOn":"2020-01-01","cancelled":true}
    Then it should be refused with 400
    And it should be "done"

  # Reading (T004)

  Scenario Outline: An assignment's state follows its checks and the day in UTC
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text"
    And the checks "<answered>" were answered
    When it is "<now>"
    Then it should be "<state>"

    Examples:
      | answered | now                      | state   |
      | w1       | 2027-01-15T23:59:59Z     | open    |
      | w1       | 2027-01-16T00:00:00Z     | overdue |
      | w1, w2   | 2027-01-16T00:00:00Z     | done    |

  Scenario: The list starts with what is late, then what is due first; done and cancelled ones come last, the newest first
    Given these assignments of one word each:
      | title     | reviewer | due        | then      |
      | done-1    | ann      | 2027-01-02 | answered  |
      | later     | bob      | 2027-03-01 |           |
      | cancelled | ann      | 2027-01-01 | cancelled |
      | late      | ann      | 2027-01-05 |           |
      | sooner-1  | ann      | 2027-02-01 |           |
      | done-2    | bob      | 2027-01-01 | answered  |
      | later-yet | ann      | 2027-01-04 |           |
      | sooner-2  | bob      | 2027-02-01 |           |
    When it is "2027-01-10T10:00:00Z"
    Then the list should be "later-yet, late, sooner-1, sooner-2, later, done-2, done-1, cancelled"
    And the list with {"state":"overdue"} should be "later-yet, late" of 2
    And the list with {"reviewer":"bob"} should be "sooner-2, later, done-2" of 3
    And the list with {"reviewer":"me"} read by "bob" should be "sooner-2, later, done-2" of 3
    And the list with {"reviewer":"me","state":"done"} read by "bob" should be "done-2" of 1
    And the list with {"language":"ha"} should be "" of 0
    And the list with {"limit":2,"offset":1} should be "late, sooner-1" of 8

  Scenario: Only an editor sees who reviews and who assigned
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    Then an editor should read the reviewer "ann" and the author "ed@example.org", in the list and in the assignment
    And anyone else should read neither, in the list and in the assignment

  Scenario: Who answered is told with the answer, to editors only
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    Then nobody should be named as having answered "w1"
    When "ann" answers "w1" with Yes
    And the assignment is changed with {"reviewerId":"bob"}
    Then an editor should read that "ann@example.org" answered "w1", in the assignment and in the item
    And anyone else should read no name there

  Scenario: Whoever sees no names lists by a reviewer only for themselves
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    When someone who is not an editor lists with {"reviewer":"ann"}
    Then it should be refused with 403
    When someone who is not an editor lists with {"reviewer":"me"}
    Then it should be stored

  Scenario: A reviewer who was removed or is no longer an editor is said to be unable to review
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    When "ann" is no longer an editor
    Then its reviewer should be "ann", who cannot review

  Scenario: The items show each asset's text now, a deleted one its last
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text"
    When the text of "w1" becomes "samaki"
    And "w2" is deleted
    Then the items should read "samaki, w2 (deleted)"

  Scenario: An item is read as it is now, with its checks
    Given letters 1 to 1 of "sw" are assigned to "ann" with the checklist "text-audio"
    Then the item "g1" should show its content, the recordings "s1 s3" and the checks "g1, g1/s1, g1/s3"
    When "g1" is deleted
    Then the item "g1" should be deleted, with no content, no recordings and the checks "g1, g1/s1, g1/s3"
    When the item "w1" is read
    Then it should be refused with 404

  # Answering (T005)

  Scenario: Yes on a text makes the asset native reviewed, in the reviewer's name
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text-audio"
    When "ann" answers "w1" with Yes
    Then the review states should be "w1 nativeReviewed by ann@example.org"
    And 0 of 2 items should be done
    When "ann" answers "w1/-" with Yes and the comment "clear"
    Then the review states should be "w1 nativeReviewed by ann@example.org, w1/- nativeReviewed (clear) by ann@example.org"
    And 1 of 2 items should be done

  Scenario: An item answered in part is not done, and its open check is answered another day
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text-audio"
    When "ann" answers "w1" with Yes
    Then it should be "open"
    When it is "2027-01-16T09:00:00Z"
    Then it should be "overdue"
    And 0 of 1 items should be done
    When "ann" answers "w1/-" with Skip and the comment "noisy"
    Then it should be "done"
    And the review states should be "w1 nativeReviewed by ann@example.org"

  Scenario: Problem needs a comment, and marks the asset or its recording
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text-audio"
    When "ann" answers "w1/-" with Problem
    Then it should be refused with 400 naming "comment"
    When "ann" answers "w1/-" with Problem and the comment "too quiet"
    Then the review states should be "w1/- problemFound (too quiet) by ann@example.org"
    And 1 item should have a problem

  Scenario: Skip needs a comment, finishes the check and sets no state
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    When "ann" answers "w1" with Skip
    Then it should be refused with 400 naming "comment"
    When "ann" answers "w1" with Skip and the comment "unknown word"
    Then the review states should be ""
    And it should be "done"

  Scenario: An answer says what it is about
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text-audio"
    When "ann" answers "w1" with Yes, naming no content
    Then it should be refused with 400 naming "contentMarker"
    When "ann" answers "w1/-" with Yes, naming no recording
    Then it should be refused with 400 naming "audioVersionId"

  Scenario Outline: An answer about content that is not there any more is refused, and stores neither an answer nor a state
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text-audio"
    And "ann" has "w1" open
    When the library changes: <change>
    And "ann" answers "<check>" with Yes
    Then it should be refused with 409 as "REVIEW_CONTENT_CHANGED"
    And the review states should be ""
    And 0 of 1 items should be done
    When "ann" answers "<check>" with Skip, naming no recording, and the comment "gone"
    Then it should be stored

    Examples:
      | change                       | check |
      | another text                 | w1    |
      | another text                 | w1/-  |
      | another recording            | w1/-  |
      | no recording                 | w1/-  |
      | deleted                      | w1    |
      | deleted                      | w1/-  |
      | deleted as the answer stores | w1    |

  Scenario Outline: A refused answer says what went: <change>
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text-audio"
    When the library changes: <change>
    And "ann" answers "w1/-" with Yes
    Then it should be refused with 409 as "REVIEW_CONTENT_CHANGED"
    And the refusal should say "<why>"

    Examples:
      | change                             | why                                   |
      | deleted as the answer stores       | This item was deleted from the library |
      | no recording as the answer stores  | The recording was replaced or removed |

  Scenario: A Skip names only the recording its check serves
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text-audio"
    When "ann" answers "w1/-" with Skip, naming the recording of "w2"
    Then it should be refused with 409 as "REVIEW_CONTENT_CHANGED"
    When "ann" has "w1" open
    And the library changes: another recording
    And "ann" answers "w1/-" with Skip and the comment "noisy"
    Then it should be refused with 409 as "REVIEW_CONTENT_CHANGED"
    And 0 of 2 items should be done

  Scenario: Answering again counts the new answer, and the history keeps both
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    When "ann" answers "w1" with Problem and the comment "typo"
    And "ann" answers "w1" with Yes
    Then the review states should be "w1 problemFound (typo) by ann@example.org, w1 nativeReviewed by ann@example.org"
    And 0 items should have a problem
    And it should be "done"

  Scenario: The same answer given again stores nothing new while the state it set stands
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text-audio"
    When "ann" answers "w1/-" with Problem and the comment "quiet"
    And "ann" answers "w2" with Skip and the comment "hm"
    And it is "2026-12-30T11:00:00Z"
    And "ann" answers "w1/-" with Problem and the comment "quiet"
    And "ann" answers "w2" with Skip and the comment "hm"
    Then the review states should be "w1/- problemFound (quiet) by ann@example.org"
    And the checks "w1/-, w2" should have been answered at "2026-12-30T10:00:00.000Z"
    When "ann" answers "w1/-" with Problem and the comment "too quiet"
    Then the review states should be "w1/- problemFound (quiet) by ann@example.org, w1/- problemFound (too quiet) by ann@example.org"
    And the checks "w1/-" should have been answered at "2026-12-30T11:00:00.000Z"

  Scenario: Two copies of one answer that arrive together add one entry to the history
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    When "ann" answers "w1" with Yes, twice at once
    Then it should be stored
    And the review states should be "w1 nativeReviewed by ann@example.org"
    And it should be "done"

  Scenario Outline: The same answer given again sets the state again when <what>
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    When "ann" answers "w1" with Yes
    And the library changes: <change>
    And "ann" answers "w1" with Yes
    Then the review states should be "<states>"

    Examples:
      | what                          | change                    | states                                                                                                            |
      | the content is another one    | another text              | w1 nativeReviewed by ann@example.org, w1 nativeReviewed by ann@example.org                                        |
      | someone set another state     | a problem found by "bob"  | w1 nativeReviewed by ann@example.org, w1 problemFound (typo) by bob@example.org, w1 nativeReviewed by ann@example.org |

  Scenario: The same answer from the next reviewer is their own
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text"
    When "ann" answers "w1" with Yes
    And "ann" answers "w2" with Skip and the comment "hm"
    And the assignment is changed with {"reviewerId":"bob"}
    And "bob" answers "w1" with Yes
    And "bob" answers "w2" with Skip and the comment "hm"
    Then the review states should be "w1 nativeReviewed by ann@example.org, w1 nativeReviewed by bob@example.org"
    And an editor should read that "bob@example.org" answered "w1", in the assignment and in the item
    And an editor should read that "bob@example.org" answered "w2", in the assignment and in the item

  Scenario: A check that set a state is not skipped; a skipped one can still be answered
    Given words 1 to 2 of "sw" are assigned to "ann" with the checklist "text"
    When "ann" answers "w1" with Yes
    And "ann" answers "w1" with Skip and the comment "hm"
    Then it should be refused with 409
    When "ann" answers "w2" with Skip and the comment "hm"
    And "ann" answers "w2" with Yes
    Then the review states should be "w1 nativeReviewed by ann@example.org, w2 nativeReviewed by ann@example.org"

  Scenario: Only the person it is assigned to answers, and nobody once it is cancelled
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    When "bob" answers "w1" with Yes
    Then it should be refused with 403
    When the assignment is changed with {"reviewerId":"bob"}
    And "ann" answers "w1" with Yes
    Then it should be refused with 403
    When the assignment is changed with {"cancelled":true}
    And "bob" answers "w1" with Yes
    Then it should be refused with 409
    And the review states should be ""

  Scenario Outline: An assignment that is <change> while an answer is on its way leaves no state behind
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    And the assignment is <change> as soon as a review is stored
    When "ann" answers "w1" with Yes
    Then it should be refused with <status>
    And the review states should be ""

    Examples:
      | change         | status |
      | cancelled      | 409    |
      | given to "bob" | 403    |

  Scenario: A check of another assignment, and one that does not exist, are not found
    Given words 1 to 1 of "sw" are assigned to "ann" with the checklist "text"
    When "ann" answers a check that is not in it
    Then it should be refused with 404
    When "ann" answers in an assignment that does not exist
    Then it should be refused with 404
