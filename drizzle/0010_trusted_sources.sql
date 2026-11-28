CREATE TABLE "trusted_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"domain" text NOT NULL,
	"categories" text[] DEFAULT '{}'::text[] NOT NULL,
	"nature" text DEFAULT 'OTHER' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"note" text,
	"origin" text DEFAULT 'USER' NOT NULL,
	"seed_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "trusted_sources_country_idx" ON "trusted_sources" USING btree ("country","position");--> statement-breakpoint
CREATE UNIQUE INDEX "trusted_sources_seed_key_idx" ON "trusted_sources" USING btree ("seed_key");