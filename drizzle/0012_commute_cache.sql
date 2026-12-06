CREATE TABLE "commute_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"mode" text NOT NULL,
	"found" boolean NOT NULL,
	"minutes" integer,
	"meters" integer,
	"transfers" integer,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "commute_cache_mode_idx" ON "commute_cache" USING btree ("mode","fetched_at");