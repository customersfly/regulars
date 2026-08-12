ALTER TABLE "campaign" ADD COLUMN "reminder_channels" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign" ADD COLUMN "review_channels" text DEFAULT 'both' NOT NULL;