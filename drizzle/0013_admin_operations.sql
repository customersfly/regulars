DROP INDEX "offer_restaurantId_idx";--> statement-breakpoint
DROP INDEX "message_stale_claim_idx";--> statement-breakpoint
CREATE INDEX "message_failed_idx" ON "message" USING btree ("restaurant_id","created_at") WHERE status = 'failed';--> statement-breakpoint
CREATE INDEX "offer_restaurant_issued_idx" ON "offer" USING btree ("restaurant_id","issued_at");--> statement-breakpoint
CREATE INDEX "message_stale_claim_idx" ON "message" USING btree ("created_at") WHERE status = 'pending';--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_check_amount_nonneg" CHECK (check_amount_cents is null or check_amount_cents >= 0);