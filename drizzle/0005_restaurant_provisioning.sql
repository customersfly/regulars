ALTER TABLE "restaurant" ADD COLUMN "logo_key" text;--> statement-breakpoint
ALTER TABLE "restaurant" ADD COLUMN "google_review_url" text;--> statement-breakpoint
ALTER TABLE "restaurant" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "restaurant" ADD COLUMN "google_place_id" text;--> statement-breakpoint
ALTER TABLE "restaurant" ADD COLUMN "paused_at" timestamp with time zone;