-- Hand-edited after generation, as 0022 and 0029 were: IF NOT EXISTS on both
-- indexes so an operator may build either by hand with CONCURRENTLY before the
-- deploy (docs/provisioning.md), and the lock_timeout fuse around the lot.
--
-- Two of these can fail a deploy, and both fail safely — the whole
-- transaction rolls back and nothing ships:
--
-- - The unique index on (restaurant_id, phone) refuses if production already
--   holds two guests on one number at one restaurant. Run the pre-flight in
--   docs/provisioning.md first and resolve any duplicates by hand. Rows
--   written before this migration keep their raw phone text, so two
--   spellings of one number are two rows to the index; the signup flow
--   stores E.164 from here on.
-- - The CHECK on restaurant.redemption cannot fail on existing rows, since
--   every one of them takes the default.
--
-- ADD COLUMN with a constant DEFAULT is metadata-only on this Postgres; no
-- table rewrite.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "offer" ADD COLUMN "redeemed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "restaurant" ADD COLUMN "redemption" text DEFAULT 'online' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customer_restaurant_phone_uq" ON "customer" USING btree ("restaurant_id","phone");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offer_engaged_idx" ON "offer" USING btree (least("clicked_at", "redeemed_at")) WHERE clicked_at is not null or redeemed_at is not null;--> statement-breakpoint
ALTER TABLE "restaurant" ADD CONSTRAINT "restaurant_redemption_valid" CHECK ("restaurant"."redemption" in ('online', 'in-store', 'both'));--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
