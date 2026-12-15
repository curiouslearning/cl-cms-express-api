# Data model

| Table | Change | Rule |
|---|---|---|
| `sessions` | `expires_at timestamptz` nullable | End of the session; null = `created_at` + 14 days |
| `mcp_tokens` | `expires_at timestamptz` nullable | End of the token; null = `created_at` + 90 days |
| `mcp_tokens` | unique index on `token_hash` (replaces `mcp_tokens_token_hash_idx`) | One token per hash |
