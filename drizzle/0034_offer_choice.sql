-- Hand-edited after generation: IF NOT EXISTS on the index so an operator may
-- build it by hand with CONCURRENTLY before the deploy, the lock_timeout fuse
-- around the lot, and the backfill that makes the column true of rows that
-- already exist.
--
-- `chosen_item_id` is the gift a guest picked, written by the door they tapped
-- in the same statement that stamps `clicked_at` or `redeemed_at`
-- (decisions.md §52). So it is non-null exactly when an offer is engaged, and
-- the backfill below gives every engaged offer its pick. Each existing offer
-- carries exactly one item after 0033, so there is only one gift it can be.
-- An unengaged offer stays unpicked: an offer of one reads its only gift as
-- the answer (`chosenOf`), and a pick nobody made is not one to invent.
--
-- The guard raises unless every engaged offer came out picked, and rolls the
-- whole deploy back if one did not.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "offer" ADD COLUMN "chosen_item_id" text;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_chosen_item_id_offer_item_id_fk" FOREIGN KEY ("chosen_item_id") REFERENCES "public"."offer_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offer_chosen_item_idx" ON "offer" USING btree ("chosen_item_id") WHERE chosen_item_id is not null;--> statement-breakpoint
UPDATE "offer" o SET "chosen_item_id" = i."id"
FROM "offer_item" i
WHERE i."offer_id" = o."id"
  AND (o."clicked_at" IS NOT NULL OR o."redeemed_at" IS NOT NULL);--> statement-breakpoint
DO $$
DECLARE unpicked bigint;
BEGIN
  SELECT count(*) INTO unpicked FROM "offer"
  WHERE ("clicked_at" IS NOT NULL OR "redeemed_at" IS NOT NULL) AND "chosen_item_id" IS NULL;
  IF unpicked > 0 THEN
    RAISE EXCEPTION '% engaged offers were left without a pick', unpicked;
  END IF;
END $$;--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
