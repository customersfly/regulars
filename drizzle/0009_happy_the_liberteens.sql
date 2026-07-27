CREATE TABLE "campaign_run" (
	"id" text PRIMARY KEY NOT NULL,
	"campaign_id" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"planned_recipients" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "campaign_run_id_campaign_uq" UNIQUE("id","campaign_id")
);
--> statement-breakpoint
DROP INDEX "customer_restaurantId_idx";--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "run_id" text;--> statement-breakpoint
ALTER TABLE "campaign_run" ADD CONSTRAINT "campaign_run_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_run_live_uq" ON "campaign_run" USING btree ("campaign_id") WHERE status = 'running';--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_run_campaign_fk" FOREIGN KEY ("run_id","campaign_id") REFERENCES "public"."campaign_run"("id","campaign_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_due_idx" ON "campaign" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE INDEX "customer_restaurant_created_idx" ON "customer" USING btree ("restaurant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "message_broadcast_claim_uq" ON "message" USING btree ("run_id","customer_id","channel") WHERE run_id is not null;--> statement-breakpoint
CREATE INDEX "offer_template_restaurant_idx" ON "offer_template" USING btree ("restaurant_id");--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_broadcast_status_valid" CHECK ("campaign"."type" <> 'broadcast' or "campaign"."status" in ('draft','scheduled','sending','sent','cancelled'));