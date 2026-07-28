DROP INDEX "offer_customer_active_uq";--> statement-breakpoint
ALTER TABLE "offer" ADD COLUMN "run_id" text;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_run_id_campaign_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."campaign_run"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_customer_active_uq" ON "offer" USING btree ("customer_id",coalesce("run_id", "campaign_id")) WHERE redeemed_at is null;