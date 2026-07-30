ALTER TABLE "campaign_run" ADD COLUMN "run_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_birthday_uq" ON "campaign" USING btree ("restaurant_id") WHERE type = 'birthday';--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_run_key_uq" ON "campaign_run" USING btree ("campaign_id","run_key") WHERE run_key is not null;--> statement-breakpoint
CREATE INDEX "customer_birthday_idx" ON "customer" USING btree ("restaurant_id","birthday_month","birthday_day") WHERE birthday_month is not null;