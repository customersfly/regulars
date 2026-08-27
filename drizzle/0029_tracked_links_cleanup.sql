ALTER TABLE "offer" DROP CONSTRAINT "offer_code_unique";--> statement-breakpoint
ALTER TABLE "offer" DROP CONSTRAINT "offer_check_amount_nonneg";--> statement-breakpoint
DROP INDEX "offer_unredeemed_issued_idx";--> statement-breakpoint
DROP INDEX "offer_redeemed_idx";--> statement-breakpoint
DROP INDEX "offer_customer_active_uq";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offer_unclicked_issued_idx" ON "offer" USING btree ("issued_at") WHERE clicked_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offer_clicked_idx" ON "offer" USING btree ("clicked_at") WHERE clicked_at is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "offer_customer_active_uq" ON "offer" USING btree ("customer_id",coalesce("run_id", "campaign_id"));--> statement-breakpoint
ALTER TABLE "campaign" DROP COLUMN "offer_ends_at";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "code";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "expires_at";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "redeemed_at";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "check_amount_cents";--> statement-breakpoint
ALTER TABLE "offer_template" DROP COLUMN "expiry_days";--> statement-breakpoint
ALTER TABLE "restaurant" DROP COLUMN "code_prefix";--> statement-breakpoint
ALTER TABLE "restaurant" DROP COLUMN "offer_expiry_days";--> statement-breakpoint
ALTER TABLE "restaurant" DROP COLUMN "avg_check_cents";
