ALTER TABLE "procedure_steps" ADD COLUMN "status" text DEFAULT 'TODO' NOT NULL;--> statement-breakpoint
ALTER TABLE "procedure_steps" ADD COLUMN "waiting_since" date;--> statement-breakpoint
ALTER TABLE "procedure_steps" ADD COLUMN "expected_days" integer;--> statement-breakpoint
ALTER TABLE "procedure_steps" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "procedure_steps" ADD COLUMN "outcome_kinds" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "procedure_steps" ADD COLUMN "document_links" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "procedure_steps" ADD COLUMN "received_document_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "procedure_steps" ADD COLUMN "notes" text;--> statement-breakpoint
UPDATE "procedure_steps" SET "status" = 'DONE' WHERE "done" = true;
