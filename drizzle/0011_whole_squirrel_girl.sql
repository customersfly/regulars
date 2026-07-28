ALTER TABLE "offer" DROP CONSTRAINT "offer_run_id_campaign_run_id_fk";
--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_run_campaign_fk" FOREIGN KEY ("run_id","campaign_id") REFERENCES "public"."campaign_run"("id","campaign_id") ON DELETE restrict ON UPDATE no action;