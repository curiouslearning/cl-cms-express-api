ALTER TABLE "languages" ADD COLUMN "status" varchar(32) DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "languages" ADD COLUMN "script" varchar(32) DEFAULT 'Latin' NOT NULL;--> statement-breakpoint
ALTER TABLE "languages" ADD COLUMN "direction" varchar(3) DEFAULT 'ltr' NOT NULL;