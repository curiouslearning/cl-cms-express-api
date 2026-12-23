Feature: The gameplay data tools never manage apps or schemas (CLT-158)
  On REST, app and schema management (create, update or delete an app; save, activate, check, import or reload a
  schema) is admin-only. Through MCP only the admin tools (`appsAdminTools`, Git Issue #113) do it; the editors' tools
  (`appsTools`) never do. The tools are built here on services that record
  every method called, and each tool is called once with a valid input: they reach only the document methods and the
  active schema read.

  Scenario: Every gameplay data tool calls only document methods and the active schema read
    Given the gameplay data tools on services that record each call
    When each of the tools is called once
    Then each tool called at least one service method
    And none of the admin methods was called: "createApp,updateApp,deleteApp,reloadSchema,save,saveDefinition,activate,check,importSchema"
    And every method called is one of "listApps,listContents,getContent,createContent,updateContent,deleteContent,prepareContentVersion,resolveContent,createLanguageVersion,getActive"
