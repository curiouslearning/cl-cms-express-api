Feature: Feature folders keep their boundaries (constitution Principle I)

  Scenario: Every feature has a composition root
    Then every folder under "src/features" should have an "index.ts"

  Scenario: Nothing outside a feature imports its internals
    Then no file outside a feature should import "@/features/<feature>/<file>"
