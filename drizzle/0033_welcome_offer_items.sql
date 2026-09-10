-- Hand-edited after generation, as 0029 and 0031 were: the generated file
-- creates `offer_item` and drops three `offer` columns in the same breath,
-- which would throw away every guest's offer text. The data steps below carry
-- it across first, and two `DO` blocks stop the deploy rather than let it ship
-- an offer with no gift in it.
--
-- What this does, in order: move each existing offer's snapshot into one
-- `offer_item`, hand each automation's template to the automation
-- (`offer_template.campaign_id`, replacing `campaign.template_id`, which is a
-- broadcast's alone from here), and only then drop the old columns.
--
-- Three things can fail a deploy, and all of them fail safely — the whole
-- migration is one transaction (decisions.md §26), so it rolls back and
-- nothing ships:
--
-- - The pre-flight raises if one template is the `template_id` of two
--   automation campaigns. `ensureCampaign` has never produced that, but the
--   backfill below would silently give the template to whichever campaign the
--   UPDATE reached last. Resolve it by hand: give one of them its own template
--   row (see docs/provisioning.md).
-- - The count guard raises unless every offer got exactly one item. The only
--   way to miss one is an offer whose campaign has no `template_id` at all,
--   which nothing writes — an announcement broadcast issues no offers.
-- - The CHECK on `campaign.template_id` cannot fail, because the statement
--   above it nulls the column on every automation row.
--
-- ADD COLUMN with a constant DEFAULT is metadata-only on this Postgres; no
-- table rewrite. Both new indexes carry IF NOT EXISTS so an operator may build
-- either by hand with CONCURRENTLY before the deploy.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
DO $$
DECLARE shared text;
BEGIN
  SELECT string_agg(template_id, ', ') INTO shared
  FROM (
    SELECT template_id
    FROM "campaign"
    WHERE "type" in ('welcome', 'birthday') AND "template_id" IS NOT NULL
    GROUP BY template_id
    HAVING count(*) > 1
  ) dupes;
  IF shared IS NOT NULL THEN
    RAISE EXCEPTION 'offer templates shared by two automations: %', shared;
  END IF;
END $$;--> statement-breakpoint
CREATE TABLE "offer_item" (
	"id" text PRIMARY KEY NOT NULL,
	"offer_id" text NOT NULL,
	"template_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"description" text NOT NULL,
	"promo_code" text,
	"ordering_url" text,
	"clicked_at" timestamp with time zone,
	"redeemed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "offer_item" ADD CONSTRAINT "offer_item_offer_id_offer_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_item" ADD CONSTRAINT "offer_item_template_id_offer_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."offer_template"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "offer_item_offer_template_uq" ON "offer_item" USING btree ("offer_id","template_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offer_item_template_idx" ON "offer_item" USING btree ("template_id");--> statement-breakpoint
INSERT INTO "offer_item" ("id", "offer_id", "template_id", "position", "description", "promo_code", "ordering_url", "clicked_at", "redeemed_at")
SELECT gen_random_uuid()::text, o."id", c."template_id", 0, o."description", o."promo_code", o."ordering_url", o."clicked_at", o."redeemed_at"
FROM "offer" o
JOIN "campaign" c ON c."id" = o."campaign_id"
WHERE c."template_id" IS NOT NULL;--> statement-breakpoint
DO $$
DECLARE offers bigint; items bigint;
BEGIN
  SELECT count(*) INTO offers FROM "offer";
  SELECT count(*) INTO items FROM "offer_item";
  IF offers <> items THEN
    RAISE EXCEPTION 'offer_item backfill covered % of % offers', items, offers;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "offer_template" ADD COLUMN "campaign_id" text;--> statement-breakpoint
ALTER TABLE "offer_template" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "offer_template" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "offer_template" ADD CONSTRAINT "offer_template_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offer_template_campaign_idx" ON "offer_template" USING btree ("campaign_id","position");--> statement-breakpoint
UPDATE "offer_template" t SET "campaign_id" = c."id"
FROM "campaign" c
WHERE c."template_id" = t."id" AND c."type" in ('welcome', 'birthday');--> statement-breakpoint
UPDATE "campaign" SET "template_id" = NULL WHERE "type" in ('welcome', 'birthday');--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_template_broadcast_only" CHECK ("campaign"."type" = 'broadcast' or "campaign"."template_id" is null);--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "description";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "promo_code";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "ordering_url";--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
