/**
 * What the audit log does not record as a `change` (Git Issue #118), by contract operation (`<METHOD> <path>` as
 * `docs/openapi.yaml` names it), each with its reason. Every other documented write of a signed-in or session-only
 * mount is recorded; a documented write on a public or token mount must be listed here (audit-log.coverage.feature).
 */
export const NOT_RECORDED: Readonly<Record<string, string>> = {
  // Their own entries (#63, #122): recorded with every outcome, never twice.
  "POST /api/revisions": "a Publish records its own entry (kind publish)",
  "POST /api/revisions/{number}/rollback":
    "a rollback records its own entry (kind rollback)",
  "POST /api/game-manifests/{id}/promotion":
    "a promote records its own entry (kind promote)",
  "POST /api/game-manifests/{id}/demotion":
    "a move back records its own entry (kind demote)",
  // Checks that store nothing.
  "POST /api/manifests/validation":
    "checks unsaved manifest entries and stores nothing",
  "POST /api/apps/{id}/schema/check": "checks a schema and stores nothing",
  "POST /api/apps/{id}/contents/{contentId}/resolve":
    "resolves a document for reading and stores nothing",
  "POST /api/apps/{id}/contents/{contentId}/versions/prepare":
    "prepares a version for another schema revision and stores nothing",
  "POST /api/requirements/{slug}/dry-run":
    "checks a requirements list and stores nothing",
  "POST /api/requirements/{slug}/cores/{core}/dry-run":
    "checks a requirements list and stores nothing",
  "POST /api/ui-texts/import/preview": "previews an import and stores nothing",
  // Public and token mounts: no content changes, or logged elsewhere.
  "POST /api/session":
    "signing in changes no content (a session of the person signing in)",
  "DELETE /api/session": "signing out changes no content",
  "POST /api/mcp":
    "each MCP write tool call is recorded by the registry, with its tool name",
  "POST /api/oauth/register":
    "an MCP client registers itself; no person, no content",
  "POST /api/oauth/authorize":
    "a member connects Claude with a token they made (recorded when the token was made)",
  "POST /api/oauth/token":
    "an MCP client exchanges a code or refreshes its access; no content",
  "POST /api/oauth/revoke": "an MCP client gives back its access; no content",
};

/** MCP write tools that store nothing (#118); every other successful write tool call that touched ids is recorded. */
export const NOT_RECORDED_TOOLS: Readonly<Record<string, string>> = {
  apps_check_schema: "checks a schema and stores nothing",
  app_contents_resolve: "resolves a document for reading and stores nothing",
  app_contents_prepare_version:
    "prepares a version for another schema revision and stores nothing",
  requirements_dry_run: "checks a requirements list and stores nothing",
};

/**
 * Operations whose ids are people's emails (Git Issue #118 review): their entries keep the person's user id as the
 * record and the path as the contract writes it (`/api/users/{email}`), never another person's email.
 */
export const BY_EMAIL: ReadonlySet<string> = new Set([
  "POST /api/users",
  "PATCH /api/users/{email}",
  "DELETE /api/users/{email}",
]);

/** `post`, `/api/words`, `/:id` → `POST /api/words/{id}`: Express `:param` and `*name` become OpenAPI `{name}`. */
export const contractOperation = (
  method: string,
  mountPath: string,
  routePath: string,
): string => {
  const joined = routePath === "/" ? mountPath : `${mountPath}${routePath}`;
  return `${method.toUpperCase()} ${joined.replace(/[:*](\w+)/g, "{$1}")}`;
};
