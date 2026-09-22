-- Hand-edited after generation, as 0035 was: IF NOT EXISTS on every index so an
-- operator may build one by hand with CONCURRENTLY before the deploy
-- (docs/provisioning.md), and the lock_timeout fuse around the lot.
--
-- `customer.referral_code` has a volatile default, so ADD COLUMN rewrites the
-- table and hands every existing guest their own code in the same statement.
-- That is the point: no backfill, and the code still running between this
-- migration and the deploy keeps inserting guests without naming the column.
-- The rewrite holds ACCESS EXCLUSIVE on `customer` for its length.
--
-- The two INSERTs at the end give every restaurant that exists today the
-- programme, ready but switched off ('draft'): "$5 off $15", five rewards a
-- guest. A restaurant has to honour the reward, so switching it on is a
-- decision made with each one. The offer's id is the one `seedTemplateId` in
-- offers.ts derives, so `ensureCampaign` adopts it. The demo restaurant gets none.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "campaign" ADD COLUMN "reward_cap" integer;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "referral_code" text DEFAULT left(replace(gen_random_uuid()::text, '-', ''), 12) NOT NULL;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "referred_by_customer_id" text;--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_referred_by_customer_id_customer_id_fk" FOREIGN KEY ("referred_by_customer_id") REFERENCES "public"."customer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "campaign_referral_uq" ON "campaign" USING btree ("restaurant_id") WHERE type = 'referral';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customer_referral_code_uq" ON "customer" USING btree ("referral_code");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_referred_by_idx" ON "customer" USING btree ("referred_by_customer_id") WHERE referred_by_customer_id is not null;--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_reward_cap_valid" CHECK ("campaign"."reward_cap" is null or "campaign"."reward_cap" between 1 and 50);--> statement-breakpoint
INSERT INTO "campaign" ("id", "restaurant_id", "type", "name", "channels", "status", "reward_cap")
SELECT gen_random_uuid()::text, r."id", 'referral', 'Refer a friend', 'both', 'draft', 5
FROM "restaurant" r
WHERE NOT r."is_demo"
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "offer_template" ("id", "restaurant_id", "campaign_id", "position", "name", "description")
SELECT c."id" || '-offer-1', c."restaurant_id", c."id", 0, 'Refer a friend', '$5 off $15'
FROM "campaign" c
WHERE c."type" = 'referral'
  AND NOT EXISTS (SELECT 1 FROM "offer_template" t WHERE t."campaign_id" = c."id")
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
