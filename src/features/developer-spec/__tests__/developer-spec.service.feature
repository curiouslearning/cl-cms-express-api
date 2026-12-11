Feature: The game developer spec documents load once, or start-up stops (CLT-131, FR-002, FR-011)
  The spec lives as Markdown in docs/game-developer-spec/. Each document starts with a front matter block (id, title,
  version, updated). A request never names a file: a fixed catalogue in code maps ids to files. A broken or missing
  document stops start-up with a message naming it, so it never ships silently.

  Scenario: The repository's documents load in catalogue order, with their versions
    When the repository's game developer spec is loaded
    Then the documents should be "game-developer-spec, asset-requirements, parent-app-contract"
    And the document "game-developer-spec" should have version "2.1" and the title "Curious Learning game developer specification"
    And the document "asset-requirements" should have version "1.0"
    And the document "parent-app-contract" should have version "1.0"
    And the main document should be "game-developer-spec"
    And each document's size should be its UTF-8 length

  Scenario: Every document fits whole in one MCP tool result
    When the repository's game developer spec is loaded
    Then each document should be smaller than half the default MCP result limit

  Scenario: The summaries carry absolute public URLs under the public base
    When the repository's game developer spec is loaded
    Then the summary of "asset-requirements" under "https://cms-api.example.org" should have the URL "https://cms-api.example.org/api/public/developer-spec/asset-requirements"

  Scenario: An unknown id finds nothing
    When the repository's game developer spec is loaded
    Then the document "nope" should not be found

  Scenario: A missing folder stops start-up, naming the folder
    When a spec folder that does not exist is loaded
    Then loading should fail with a message containing "folder"

  Scenario: A missing document stops start-up, naming the file
    Given a spec folder holding only a valid "game-developer-spec.md"
    When the spec folder is loaded
    Then loading should fail with a message containing "asset-requirements.md: the document is missing"

  Scenario Outline: A bad front matter stops start-up, naming the file and the problem
    Given a spec folder whose "asset-requirements.md" starts with <front matter>
    When the spec folder is loaded
    Then loading should fail with a message containing "asset-requirements.md: <problem>"

    Examples:
      | front matter                                                                                       | problem                                   |
      | "# No front matter"                                                                                | the document must start with a front matter block |
      | "---\nid: asset-requirements\ntitle: T\nversion: 1.0\n---"                                         | front matter is invalid (updated:          |
      | "---\nid: asset-requirements\ntitle: T\nversion: 1\nupdated: 2026-12-02\n---"                      | front matter is invalid (version: version must be major.minor |
      | "---\nid: asset-requirements\ntitle: T\nversion: 1.0\nupdated: 2026-13-40\n---"                    | front matter is invalid (updated: updated must be a date |
      | "---\nid: asset-requirements\ntitle: T\nversion: 1.0\nupdated: 2026-12-02\nowner: me\n---"         | front matter is invalid (Unrecognized key |
      | "---\nid: asset-requirements\ntitle: T\nversion: 1.0\nversion: 1.1\nupdated: 2026-12-02\n---"      | front matter key "version" appears twice  |
      | "---\nid: asset-requirements\njust words\n---"                                                     | front matter line "just words" is not     |
      | "---\nid: other-doc\ntitle: T\nversion: 1.0\nupdated: 2026-12-02\n---"                             | front matter id "other-doc" should be "asset-requirements" |

  Scenario Outline: The contributor docs point to the spec and its definition-of-done rule (FR-013)
    Given the repository file "<file>"
    Then it should mention "docs/game-developer-spec/"
    And it should mention "<rule>"

    Examples:
      | file              | rule                                                                    |
      | README.md         | updates the spec in the same pull request                               |
      | docs/mcp-tools.md | updates the spec in the same pull request                               |
      | docs/game-developer-spec/game-developer-spec.md | updates this document in the same pull request |

  Scenario: The main spec points to the parent app reading contract (issue #87)
    Given the repository file "docs/game-developer-spec/game-developer-spec.md"
    Then it should mention "`parent-app-contract`"
    And it should mention "GET /api/public/developer-spec/parent-app-contract"

  Scenario Outline: A version bump must reach the body's version line and the changelog (review T011)
    Given a spec folder whose "asset-requirements.md" has the front matter version "1.1" dated "2026-12-03" and the body <body>
    When the spec folder is loaded
    Then loading should fail with a message containing "asset-requirements.md: <problem>"

    Examples:
      | body                                                                   | problem                                                          |
      | "**Version 1.0 · 2026-12-02**\n\n- **1.1 — 2026-12-03** — Changed."    | the body says "Version 1.0 · 2026-12-02", the front matter 1.1 · 2026-12-03 |
      | "**Version 1.1 · 2026-12-03**\n\n- **1.0 — 2026-12-02** — First."      | no changelog entry "- **1.1 — 2026-12-03**"                      |

  Scenario: A document whose version line and changelog match its front matter loads
    Given a spec folder whose "asset-requirements.md" has the front matter version "1.1" dated "2026-12-03" and the body "**Version 1.1 · 2026-12-03**\n\n- **1.1 — 2026-12-03** — Changed."
    When the spec folder is loaded
    Then the document "asset-requirements" should have version "1.1"
