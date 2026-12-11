-- Down of 0034_session-token-expiry (Git Issue #70): session and token ends, and the unique token hash.
-- Once a session or token has a stored end the guards ask for --allow-data-loss; only the ends are lost, and the
-- previous image ignores them (its sessions and tokens then never expire, as before this change).
-- guard: column sessions.expires_at
-- guard: column mcp_tokens.expires_at
DROP INDEX "mcp_tokens_token_hash_key";
--> statement-breakpoint
ALTER TABLE "sessions" DROP COLUMN "expires_at";
--> statement-breakpoint
ALTER TABLE "mcp_tokens" DROP COLUMN "expires_at";
--> statement-breakpoint
CREATE INDEX "mcp_tokens_token_hash_idx" ON "mcp_tokens" USING btree ("token_hash");
