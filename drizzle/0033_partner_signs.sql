-- Hand-edited after generation, as 0029 and 0031 were: IF NOT EXISTS on the
-- index so an operator may build it by hand with CONCURRENTLY before the
-- deploy (docs/provisioning.md), and the lock_timeout fuse around the lot.
--
-- Neither statement can fail on existing rows. The column is nullable with no
-- default, so ADD COLUMN is metadata-only and no table is rewritten; and the
-- unique index is partial on `type = 'partner'`, a value no row holds yet —
-- this migration is what introduces it.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "campaign" ADD COLUMN "key" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "campaign_partner_key_uq" ON "campaign" USING btree ("restaurant_id","key") WHERE type = 'partner';--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
