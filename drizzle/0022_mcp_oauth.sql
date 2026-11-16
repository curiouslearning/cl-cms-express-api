CREATE TABLE "mcp_oauth_clients" (
	"id" text PRIMARY KEY NOT NULL,
	"client_name" text,
	"redirect_uris" json NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"first_granted_at" timestamp (3) with time zone,
	"seq" bigserial NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_oauth_codes" (
	"code_hash" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"mcp_token_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"code_challenge" text NOT NULL,
	"resource" text NOT NULL,
	"scope" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_oauth_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"mcp_token_id" text NOT NULL,
	"access_token_hash" text NOT NULL,
	"access_expires_at" timestamp (3) with time zone NOT NULL,
	"refresh_token_hash" text NOT NULL,
	"refresh_expires_at" timestamp (3) with time zone NOT NULL,
	"resource" text NOT NULL,
	"scope" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "mcp_oauth_codes_expires_at_idx" ON "mcp_oauth_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "mcp_oauth_codes_client_id_idx" ON "mcp_oauth_codes" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_oauth_grants_access_token_hash_idx" ON "mcp_oauth_grants" USING btree ("access_token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_oauth_grants_refresh_token_hash_idx" ON "mcp_oauth_grants" USING btree ("refresh_token_hash");--> statement-breakpoint
CREATE INDEX "mcp_oauth_grants_mcp_token_id_idx" ON "mcp_oauth_grants" USING btree ("mcp_token_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_grants_client_id_idx" ON "mcp_oauth_grants" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "mcp_oauth_grants_refresh_expires_at_idx" ON "mcp_oauth_grants" USING btree ("refresh_expires_at");