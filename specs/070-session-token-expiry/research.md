# Research

- **R1 Renewal cadence**: renew when the stored end is more than one hour short of 14 days from now. Rejected: renew
  on every request (a write per request); a sliding window without a stored end (cannot be revoked by time server-side).
- **R2 Rows without an end**: `expires_at` null means `created_at` + lifetime, so the previous image (which writes
  null) keeps working and its rows still expire (expand/contract).
- **R3 Unique hash**: drizzle `uniqueIndex('mcp_tokens_token_hash_key')` replaces the plain index; the mock refuses a
  duplicate hash with the same error class the contract expects.
- **R4 Upload scope**: no matrix change (see spec clarification); library media writes stay editor-only, as on REST.
- **R5 Where renewal runs**: an app-level middleware from the session feature, before the mounts, so public routes
  such as `/api/me` renew too. It skips requests with a bearer token or the test header (those are not session
  requests). Rejected: renewing inside the strategy (no access to the response to set the cookie); renewing in each
  mount's guards (misses public routes).
- **R6 Duplicate hashes at migration time**: `CREATE UNIQUE INDEX` fails inside the migration transaction and nothing
  changes; revoke one of the pair and re-run. Not pre-cleaned automatically: deleting a token is a product decision.
