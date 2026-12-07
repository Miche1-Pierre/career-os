CREATE TABLE "move_trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"move_id" uuid NOT NULL,
	"title" text NOT NULL,
	"kind" text DEFAULT 'OUTBOUND' NOT NULL,
	"origin" text NOT NULL,
	"origin_lat" double precision,
	"origin_lng" double precision,
	"destination" text NOT NULL,
	"destination_lat" double precision,
	"destination_lng" double precision,
	"date" date,
	"return_date" date,
	"frequency_text" text,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cards" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"chosen_option_id" text,
	"notes" text,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checked_at" date,
	"provenance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "move_trips" ADD CONSTRAINT "move_trips_move_id_moves_id_fk" FOREIGN KEY ("move_id") REFERENCES "public"."moves"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "move_trips_move_idx" ON "move_trips" USING btree ("move_id","position");--> statement-breakpoint
CREATE INDEX "move_trips_date_idx" ON "move_trips" USING btree ("date");