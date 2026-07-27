CREATE TABLE "campaign" (
	"id" text PRIMARY KEY NOT NULL,
	"restaurant_id" text NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"template_id" text,
	"channels" text DEFAULT 'email' NOT NULL,
	"subject" text,
	"body" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"scheduled_for" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"offer_ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message" (
	"id" text PRIMARY KEY NOT NULL,
	"restaurant_id" text,
	"customer_id" text,
	"offer_id" text,
	"campaign_id" text,
	"run_key" text,
	"user_id" text,
	"demo_lead_id" text,
	"channel" text NOT NULL,
	"kind" text NOT NULL,
	"recipient" text NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"attempts" integer DEFAULT 1 NOT NULL,
	"sent_at" timestamp with time zone,
	"provider_id" text,
	"delivered_at" timestamp with time zone,
	"clicked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "offer_template" (
	"id" text PRIMARY KEY NOT NULL,
	"restaurant_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"expiry_days" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_count_entry" (
	"id" text PRIMARY KEY NOT NULL,
	"restaurant_id" text NOT NULL,
	"count" integer NOT NULL,
	"rating" real,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "offer_customer_active_uq";--> statement-breakpoint
ALTER TABLE "offer" ADD COLUMN "campaign_id" text;--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_template_id_offer_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."offer_template"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_offer_id_offer_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_demo_lead_id_demo_lead_id_fk" FOREIGN KEY ("demo_lead_id") REFERENCES "public"."demo_lead"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_template" ADD CONSTRAINT "offer_template_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_count_entry" ADD CONSTRAINT "review_count_entry_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_restaurantId_idx" ON "campaign" USING btree ("restaurant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_welcome_uq" ON "campaign" USING btree ("restaurant_id") WHERE type = 'welcome';--> statement-breakpoint
CREATE UNIQUE INDEX "message_fanout_send_uq" ON "message" USING btree ("campaign_id","run_key","customer_id","channel") WHERE campaign_id is not null and run_key is not null;--> statement-breakpoint
CREATE INDEX "message_offer_kind_idx" ON "message" USING btree ("offer_id","kind");--> statement-breakpoint
CREATE INDEX "message_restaurant_created_idx" ON "message" USING btree ("restaurant_id","created_at");--> statement-breakpoint
CREATE INDEX "review_count_restaurant_created_idx" ON "review_count_entry" USING btree ("restaurant_id","created_at");--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_campaign_id_campaign_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_customer_active_uq" ON "offer" USING btree ("customer_id","campaign_id") WHERE redeemed_at is null;--> statement-breakpoint
-- Hand-written backfill. campaign_id was softened to nullable above so it can
-- be added to existing rows, filled here, and only then made NOT NULL. All of
-- this runs inside the migration's single transaction, so a failure leaves
-- offer_description intact and nothing half-migrated.
-- Every restaurant's current welcome text becomes its first library template.
INSERT INTO "offer_template" ("id", "restaurant_id", "name", "description")
SELECT gen_random_uuid()::text, "id", 'Welcome offer', "offer_description" FROM "restaurant";--> statement-breakpoint
-- ...reached through a permanent system campaign. The demo restaurant really
-- does text its welcome offer, so it is the one seeded on both channels.
INSERT INTO "campaign" ("id", "restaurant_id", "type", "name", "status", "channels", "template_id")
SELECT gen_random_uuid()::text, t."restaurant_id", 'welcome', 'Welcome offer', 'active',
       CASE WHEN r."is_demo" THEN 'both' ELSE 'email' END, t."id"
FROM "offer_template" t JOIN "restaurant" r ON r."id" = t."restaurant_id";--> statement-breakpoint
-- Every offer issued so far is a welcome offer, so the correlation is
-- unambiguous: each one belongs to its restaurant's welcome campaign.
UPDATE "offer" SET "campaign_id" =
  (SELECT c."id" FROM "campaign" c
    WHERE c."restaurant_id" = "offer"."restaurant_id" AND c."type" = 'welcome');--> statement-breakpoint
ALTER TABLE "offer" ALTER COLUMN "campaign_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurant" DROP COLUMN "offer_description";