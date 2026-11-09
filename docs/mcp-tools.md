# MCP tools

The CMS API exposes its operations to MCP clients as **tools**. A tool is one function of one feature, described by a
Zod schema, called through the registry in `src/features/mcp/`. This page is the catalogue and the rules every tool
follows. A contract test (`src/features/mcp/__tests__/mcp.contract.feature`) fails when a registered tool has no entry
below, when an entry names a tool that is not registered, when the `Requires` or `Annotations` line differs from the
tool's definition, or when no scenario carries the tool's `@tool:<name>` tag.

## Conventions

- **Names** are `<domain>_<verb>[_<noun>]` in snake_case, matching `^[a-z][a-z0-9_]{0,63}$`, unique across the server.
  A released name is public API: to rename a tool, add the new one and deprecate the old one.
- **Input** is parsed with the tool's Zod schema before the handler runs; the handler only sees parsed input.
- **Output** is `structuredContent`; URLs inside are absolute.
- **Annotations**: a `read` tool sets `readOnlyHint`; a delete tool (name `<domain>_delete[_<noun>]`) sets
  `destructiveHint`; a tool that is safe to repeat sets `idempotentHint`.
- **Writes** are logged once per call as `mcp tool write` with the tool, the token id, the affected asset ids and
  whether it succeeded. Inputs, emails and tokens are never logged.

## Error codes

A failing call answers `{ isError: true, code, message, details? }`; the message ends with a sentence on what to do next.

| Code | Meaning |
|---|---|
| `VALIDATION` | The input is wrong; `details` lists each Zod issue with its path. |
| `NOT_FOUND` | No such tool, or no such asset. |
| `CONFLICT` | The state does not allow it (a duplicate, a changed library, a plan with conflicts). |
| `REFERENCED` | The asset is still used; `details` has the usages. |
| `FORBIDDEN` | The token may not call this tool. A hidden tool and a missing one answer alike. |
| `INTERNAL` | An unexpected failure; the cause is logged, never returned. |

## Permission matrix

| `Requires` | `upload` token | `edit` token of an admin or user | `edit` token of a contributor |
|---|---|---|---|
| `read` | yes | yes | yes |
| `upload` | yes | yes | yes |
| `edit` | no | yes | no |

The owner's role is read on every call, so a demoted owner loses write tools at once, and a removed owner's token
authenticates to nothing.

## Catalogue entry format

Each tool has a heading `### \`tool_name\``, then these two lines (checked by the contract test), then free text:

    ### `domain_verb`

    - **Requires**: `read`
    - **Annotations**: readOnly=true, destructive=false, idempotent=true

(The example is indented so the contract test does not take it for an entry.)

## Tools

No tools are registered yet.
