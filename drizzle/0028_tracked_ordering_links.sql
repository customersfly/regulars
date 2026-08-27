ALTER TABLE "offer" ADD COLUMN "promo_code" text;--> statement-breakpoint
ALTER TABLE "offer" ADD COLUMN "clicked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "offer_template" ADD COLUMN "promo_code" text;--> statement-breakpoint
ALTER TABLE "restaurant" ADD COLUMN "ordering_url" text;