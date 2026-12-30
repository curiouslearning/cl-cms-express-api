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
