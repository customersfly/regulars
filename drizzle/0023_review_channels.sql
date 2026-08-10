ALTER TABLE "campaign" ADD COLUMN "review_channels" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
-- Backfill: rows on 'both'/'sms' are owners who consented to review texts under
-- the old combined "Reminder & review texts" switch; splitting the column must
-- not silently change what they send. Copied unconditionally — a no-op where it
-- is 'email', and the column is meaningless off the welcome row either way.
UPDATE "campaign" SET "review_channels" = "sequence_channels";