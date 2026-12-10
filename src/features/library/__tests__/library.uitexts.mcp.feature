Feature: UI text through MCP (Git Issue #43, piece 3)
  Claude drafts translations through the library tools: one at a time (library_create_asset, library_update_asset) or a
  whole language in one bulk write (library_upsert_assets, natural key "uiKey"). Whatever Claude writes is a draft made
  from the English as it is now; only a person signed in to the CMS approves (no tool does). The drafting read lists
  what a language still needs, with the English and the rules for writing it. English comes from the app's file.

  Background:
    Given an admin sends POST "/api/ui-texts/import" with {"strings":{"common.cancel":"Cancel","parent.levelOf":"Level {x} of {y}","parent.dayInitials":"M,T,W,T,F,S,S","common.back":"Back"}}
    And an "edit" token owned by a "user"

  @tool:library_list_ui_text_to_translate
  Scenario: The drafting read lists the missing and out-of-date strings of a language with their English
    Given I call the tool "library_create_asset" with {"type":"ui_text","language":"fr","uiKey":"common.cancel","text":"Annuler"}
    And I remember the result field "id" as "cancel"
    And an admin sends POST "/api/ui-texts/{{cancel}}/approval" with {}
    And I call the tool "library_create_asset" with {"type":"ui_text","language":"fr","uiKey":"common.back","text":"Retour"}
    And an admin sends POST "/api/ui-texts/import" with {"strings":{"common.cancel":"Cancel it"}}
    When I call the tool "library_list_ui_text_to_translate" with {"language":"fr"}
    Then the result is not an error
    And the result "language" equals "fr"
    And the result "sourceLanguage" equals "en"
    And the result "total" equals 4
    And the result "counts" equals {"missing":2,"draft":1,"outOfDate":1,"approved":0}
    And the result "rules" contains "{placeholders}"
    And the result "rules" contains "draft"
    And the result "items" has 3 items
    And the result "items.0" equals {"uiKey":"common.cancel","state":"outOfDate","english":"Cancel it","text":"Annuler","writtenFor":"Cancel"}
    And the result "items.1" equals {"uiKey":"parent.levelOf","state":"missing","english":"Level {x} of {y}","text":null,"writtenFor":null}
    And the result "items.2.uiKey" equals "parent.dayInitials"
    And the result "items.2.note" contains "7 parts"
    When I call the tool "library_list_ui_text_to_translate" with {"language":"fr","states":["draft"]}
    Then the result "items" has 1 items
    And the result "items.0" equals {"uiKey":"common.back","state":"draft","english":"Back","text":"Retour","writtenFor":"Back"}
    When I call the tool "library_list_ui_text_to_translate" with {"language":"en"}
    Then the result is an error "VALIDATION"
    And the error message should include "English"
    When I call the tool "library_list_ui_text_to_translate" with {"language":"zz"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_list_ui_text_to_translate" with {"language":"fr","states":["approved"]}
    Then the result is an error "VALIDATION"

  @tool:library_update_asset
  Scenario: A translation written through MCP is a draft, and rewording an approved one makes it a draft again
    When I call the tool "library_create_asset" with {"type":"ui_text","language":"fr","uiKey":"parent.levelOf","text":"Niveau {x} sur {y}"}
    Then the result is not an error
    And the result "type" equals "ui_text"
    And the result "key" equals "fr.ui_text.parent-levelof"
    And the result "uiKey" equals "parent.levelOf"
    And the result "state" equals "draft"
    And the result "sourceText" equals "Level {x} of {y}"
    And I remember the result field "id" as "level"
    Given an admin sends POST "/api/ui-texts/{{level}}/approval" with {}
    When I call the tool "library_update_asset" with {"key":"fr.ui_text.parent-levelof","text":"Niveau {x} de {y}"}
    Then the result is not an error
    And the result "text" equals "Niveau {x} de {y}"
    And the result "state" equals "draft"
    And the result "approvedAt" equals null
    And the result "id" equals "{{level}}"
    And the result "key" equals "fr.ui_text.parent-levelof"

  @tool:library_create_asset
  Scenario: A translation without its English, with other placeholders, or a second one for its key is refused
    When I call the tool "library_create_asset" with {"type":"ui_text","language":"fr","uiKey":"common.unknown","text":"Inconnu"}
    Then the result is an error "VALIDATION"
    And the error message should include "English"
    When I call the tool "library_create_asset" with {"type":"ui_text","language":"fr","uiKey":"parent.levelOf","text":"Niveau {x}"}
    Then the result is an error "VALIDATION"
    And the error message should include "{y}"
    When I call the tool "library_create_asset" with {"type":"ui_text","language":"fr","uiKey":"common.back","text":"Retour"}
    And I call the tool "library_create_asset" with {"type":"ui_text","language":"fr","uiKey":"common.back","text":"Revenir"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_update_asset" with {"key":"fr.ui_text.common-back","text":"Retour {x}"}
    Then the result is an error "VALIDATION"

  @tool:library_upsert_assets
  Scenario: A language's drafts in one bulk write: the dry run shows the conflicts, the apply is refused until they are gone
    When I call the tool "library_upsert_assets" with {"language":"fr","type":"ui_text","items":[{"uiKey":"common.cancel","text":"Annuler"},{"uiKey":"parent.levelOf","text":"Niveau {x}"},{"uiKey":"common.nope","text":"Non"},{"uiKey":"common.back","text":"Retour"},{"uiKey":"common.back","text":"Revenir"}]}
    Then the result is not an error
    And the result "dryRun" equals true
    And the result "created" has 1 items
    And the result "conflicts" has 4 items
    And the result "conflicts.0.index" equals 1
    And the result "conflicts.0.reason" contains "{y}"
    And the result "conflicts.1.index" equals 2
    And the result "conflicts.1.reason" contains "English"
    And the result "conflicts.2.index" equals 3
    And the result "conflicts.2.reason" contains "Duplicate in the batch"
    And the result "conflicts.3.index" equals 4
    When I apply the upsert {"language":"fr","type":"ui_text","items":[{"uiKey":"common.cancel","text":"Annuler"},{"uiKey":"parent.levelOf","text":"Niveau {x}"},{"uiKey":"common.nope","text":"Non"},{"uiKey":"common.back","text":"Retour"},{"uiKey":"common.back","text":"Revenir"}]}
    Then the result is an error "CONFLICT"
    And the error details should include "Duplicate in the batch"
    When I call the tool "library_get_asset" with {"key":"fr.ui_text.common-cancel"}
    Then the result is an error "NOT_FOUND"
    When I apply the upsert {"language":"fr","type":"ui_text","items":[{"uiKey":"common.cancel","text":"Annuler"},{"uiKey":"parent.levelOf","text":"Niveau {x} sur {y}"},{"uiKey":"common.back","text":"Retour"}]}
    Then the result is not an error
    And the result "applied" equals true
    And the result "created" has 3 items
    And the result "created.0.key" equals "fr.ui_text.common-cancel"
    And I remember the result field "created.0.id" as "cancel"
    And I remember the result field "created.2.id" as "back"
    When I call the tool "library_get_asset" with {"key":"fr.ui_text.parent-levelof"}
    Then the result "text" equals "Niveau {x} sur {y}"
    When I call the tool "library_list_ui_text_to_translate" with {"language":"fr","states":["draft"]}
    Then the result "counts" equals {"missing":1,"draft":3,"outOfDate":0,"approved":0}
    And the result "items.1.writtenFor" equals "Level {x} of {y}"
    Given an admin sends POST "/api/ui-texts/{{cancel}}/approval" with {}
    And an admin sends POST "/api/ui-texts/{{back}}/approval" with {}
    When I apply the upsert {"language":"fr","type":"ui_text","items":[{"uiKey":"common.cancel","text":"Annuler"},{"uiKey":"common.back","text":"Revenir"}]}
    Then the result "applied" equals true
    And the result "unchanged" equals 1
    And the result "changed" has 1 items
    And the result "changed.0.key" equals "fr.ui_text.common-back"
    And the result "changed.0.after" equals {"text":"Revenir"}
    When I call the tool "library_list_ui_text_to_translate" with {"language":"fr","states":["missing"]}
    Then the result "counts" equals {"missing":1,"draft":2,"outOfDate":0,"approved":1}

  @tool:library_upsert_assets
  Scenario: English isn't written in bulk: it comes from the app's file
    When I call the tool "library_upsert_assets" with {"language":"en","type":"ui_text","items":[{"uiKey":"common.cancel","text":"Cancel"}]}
    Then the result is an error "VALIDATION"
    And the error message should include "import"

  @tool:library_delete_asset
  Scenario: A recording can be added, and the English stays while it has translations
    Given a base64 "mpeg" payload remembered as "mp3"
    And I call the tool "library_create_asset" with {"type":"ui_text","language":"fr","uiKey":"common.cancel","text":"Annuler"}
    When I call the tool "library_set_audio" with {"key":"fr.ui_text.common-cancel","mimeType":"audio/mpeg","dataBase64":"{{mp3}}"}
    Then the result is not an error
    And the result "audioState" equals "linked"
    When I call the tool "library_remove_audio" with {"key":"fr.ui_text.common-cancel"}
    Then the result is not an error
    When I call the tool "library_delete_asset" with {"key":"en.ui_text.common-cancel"}
    Then the result is an error "CONFLICT"
    When I call the tool "library_delete_asset" with {"key":"fr.ui_text.common-cancel"}
    Then the result "deleted" equals true
    When I call the tool "library_delete_asset" with {"key":"en.ui_text.common-cancel"}
    Then the result "deleted" equals true
