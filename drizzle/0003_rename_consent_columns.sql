ALTER TABLE "customer" RENAME COLUMN "consent_at" TO "email_consent_at";--> statement-breakpoint
ALTER TABLE "customer" RENAME COLUMN "unsubscribed_at" TO "email_opted_out_at";
