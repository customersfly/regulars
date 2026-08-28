-- Hand-edited after generation (IF NOT EXISTS, the lock_timeout fuse, and the
-- dedupe below), which db:generate never undoes — see 0022 for why that is
-- safe for a file production has not run. The dev branch applied an earlier
-- revision of this file; every statement added since is a no-op on a database
-- where the unique index already built (the dedupe matches nothing there, and
-- SET LOCAL dies with its transaction), so the recorded run and this text
-- cannot disagree about any database's end state.
--
-- The fuse, exactly as 0022 sets it for the same table: a plain CREATE INDEX
-- takes a SHARE lock that blocks writes to "offer" — every signup's offer
-- insert among them — and lock_timeout bounds the wait to *acquire* it, so a
-- deploy queued behind some long transaction fails fast and rolls back instead
-- of piling writes up behind itself. The by-hand CONCURRENTLY escape hatch and
-- its checks are in docs/provisioning.md.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "offer" DROP CONSTRAINT "offer_code_unique";--> statement-breakpoint
ALTER TABLE "offer" DROP CONSTRAINT "offer_check_amount_nonneg";--> statement-breakpoint
DROP INDEX "offer_unredeemed_issued_idx";--> statement-breakpoint
DROP INDEX "offer_redeemed_idx";--> statement-breakpoint
DROP INDEX "offer_customer_active_uq";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offer_unclicked_issued_idx" ON "offer" USING btree ("issued_at") WHERE clicked_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offer_clicked_idx" ON "offer" USING btree ("clicked_at") WHERE clicked_at is not null;--> statement-breakpoint
-- The unique index below is WIDER than the one just dropped: the old one was
-- partial on "redeemed_at is null", so a redeemed offer plus a live reissue
-- for the same (customer, send) was a legal pair — the admin's undo-and-reissue
-- flow produced exactly that shape. A full unique index over such a pair
-- raises 23505, and drizzle runs every pending migration in one transaction,
-- so one legacy pair anywhere would roll back the whole deploy. Duplicates are
-- resolved first: keep the newest offer per slot — the same row the app's
-- adopt-on-conflict paths pick (ORDER BY issued_at DESC) — and let the delete
-- cascade take the older offer's message rows with it. On any database with no
-- such pairs (every known one today) this deletes nothing.
DELETE FROM "offer" o USING "offer" newer
WHERE newer."customer_id" = o."customer_id"
  AND coalesce(newer."run_id", newer."campaign_id") = coalesce(o."run_id", o."campaign_id")
  AND (newer."issued_at" > o."issued_at" OR (newer."issued_at" = o."issued_at" AND newer."id" > o."id"));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "offer_customer_active_uq" ON "offer" USING btree ("customer_id",coalesce("run_id", "campaign_id"));--> statement-breakpoint
ALTER TABLE "campaign" DROP COLUMN "offer_ends_at";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "code";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "expires_at";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "redeemed_at";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "check_amount_cents";--> statement-breakpoint
ALTER TABLE "offer_template" DROP COLUMN "expiry_days";--> statement-breakpoint
ALTER TABLE "restaurant" DROP COLUMN "code_prefix";--> statement-breakpoint
ALTER TABLE "restaurant" DROP COLUMN "offer_expiry_days";--> statement-breakpoint
ALTER TABLE "restaurant" DROP COLUMN "avg_check_cents";--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
