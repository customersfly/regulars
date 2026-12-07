CREATE TABLE "campaign" (
	"id" text PRIMARY KEY,
	"restaurant_id" text NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"template_id" text,
	"channels" text DEFAULT 'email' NOT NULL,
	"reminder_channels" text DEFAULT 'email' NOT NULL,
	"review_channels" text DEFAULT 'both' NOT NULL,
	"subject" text,
	"body" text,
	"sms_body" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"reward_cap" integer,
	"scheduled_for" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_type_valid" CHECK ("type" in ('welcome', 'birthday', 'referral', 'broadcast')),
	CONSTRAINT "campaign_status_valid" CHECK (case when "type" = 'broadcast' then "status" in ('draft', 'scheduled', 'sending', 'sent', 'cancelled') else "status" in ('draft', 'active') end),
	CONSTRAINT "campaign_channels_valid" CHECK ("channels" in ('email', 'sms', 'both')),
	CONSTRAINT "campaign_reminder_channels_valid" CHECK ("reminder_channels" in ('email', 'sms', 'both')),
	CONSTRAINT "campaign_review_channels_valid" CHECK ("review_channels" in ('email', 'sms', 'both')),
	CONSTRAINT "campaign_template_broadcast_only" CHECK ("type" = 'broadcast' or "template_id" is null),
	CONSTRAINT "campaign_reward_cap_valid" CHECK ("reward_cap" is null or "reward_cap" between 1 and 50)
);
--> statement-breakpoint
CREATE TABLE "campaign_run" (
	"id" text PRIMARY KEY,
	"campaign_id" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"planned_recipients" integer DEFAULT 0 NOT NULL,
	"local_date" date,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "campaign_run_id_campaign_uq" UNIQUE("id","campaign_id"),
	CONSTRAINT "campaign_run_status_valid" CHECK ("status" in ('running', 'done', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "customer" (
	"id" text PRIMARY KEY,
	"restaurant_id" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"birthday_month" integer,
	"birthday_day" integer,
	"email_consent_at" timestamp with time zone NOT NULL,
	"email_opted_out_at" timestamp with time zone,
	"sms_consent_at" timestamp with time zone,
	"sms_opted_out_at" timestamp with time zone,
	"unsubscribe_token" text NOT NULL,
	"referral_code" text DEFAULT left(replace(gen_random_uuid()::text, '-', ''), 12) NOT NULL,
	"partner_id" text,
	"referred_by_customer_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_birthday_valid" CHECK (("birthday_month" is null) = ("birthday_day" is null) and ("birthday_month" is null or ("birthday_month" between 1 and 12 and "birthday_day" between 1 and case "birthday_month" when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end)))
);
--> statement-breakpoint
CREATE TABLE "demo_lead" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "job_run" (
	"job" text PRIMARY KEY,
	"last_started_at" timestamp with time zone,
	"last_finished_at" timestamp with time zone,
	"last_succeeded_at" timestamp with time zone,
	"last_error" text,
	"last_counts" jsonb
);
--> statement-breakpoint
CREATE TABLE "message" (
	"id" text PRIMARY KEY,
	"restaurant_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"offer_id" text,
	"campaign_id" text NOT NULL,
	"run_id" text,
	"channel" text NOT NULL,
	"kind" text NOT NULL,
	"recipient" text NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"sent_at" timestamp with time zone,
	"provider_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_channel_valid" CHECK ("channel" in ('email', 'sms')),
	CONSTRAINT "message_status_valid" CHECK ("status" in ('pending', 'sent', 'failed', 'skipped')),
	CONSTRAINT "message_kind_valid" CHECK ("kind" in ('welcome', 'reminder', 'review-request', 'referral-invite', 'referral-reward', 'birthday', 'broadcast'))
);
--> statement-breakpoint
CREATE TABLE "offer" (
	"id" text PRIMARY KEY,
	"token" text NOT NULL,
	"restaurant_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"campaign_id" text NOT NULL,
	"run_id" text,
	"reward_id" text,
	"clicked_at" timestamp with time zone,
	"called_at" timestamp with time zone,
	"redeemed_at" timestamp with time zone,
	"chosen_item_id" text,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "offer_item" (
	"id" text PRIMARY KEY,
	"offer_id" text NOT NULL,
	"template_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"description" text NOT NULL,
	"promo_code" text,
	"ordering_url" text
);
--> statement-breakpoint
CREATE TABLE "offer_template" (
	"id" text PRIMARY KEY,
	"restaurant_id" text NOT NULL,
	"campaign_id" text,
	"position" integer DEFAULT 0 NOT NULL,
	"retired_at" timestamp with time zone,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"promo_code" text,
	"ordering_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner" (
	"id" text PRIMARY KEY,
	"restaurant_id" text NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"qr_pdf_key" text,
	"qr_pdf_uploaded_at" timestamp with time zone,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"key" text PRIMARY KEY,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_reward" (
	"id" text PRIMARY KEY,
	"restaurant_id" text NOT NULL,
	"campaign_id" text NOT NULL,
	"referrer_id" text NOT NULL,
	"friend_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "restaurant" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"logo_key" text,
	"qr_pdf_key" text,
	"qr_pdf_uploaded_at" timestamp with time zone,
	"google_review_url" text,
	"google_place_id" text,
	"ordering_url" text,
	"ordering_phone" text,
	"redemption" text DEFAULT 'online' NOT NULL,
	"contact_email" text,
	"accent" text,
	"address" text,
	"paused_at" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurant_redemption_valid" CHECK ("redemption" in ('online', 'in-store', 'both'))
);
--> statement-breakpoint
CREATE TABLE "restaurant_member" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"restaurant_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_count_entry" (
	"id" text PRIMARY KEY,
	"restaurant_id" text NOT NULL,
	"count" integer NOT NULL,
	"rating" real,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL UNIQUE,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text NOT NULL UNIQUE,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"role" text
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "campaign_restaurant_idx" ON "campaign" ("restaurant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_welcome_uq" ON "campaign" ("restaurant_id") WHERE type = 'welcome';--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_birthday_uq" ON "campaign" ("restaurant_id") WHERE type = 'birthday';--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_referral_uq" ON "campaign" ("restaurant_id") WHERE type = 'referral';--> statement-breakpoint
CREATE INDEX "campaign_due_idx" ON "campaign" ("status","scheduled_for");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_run_live_uq" ON "campaign_run" ("campaign_id") WHERE status = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_run_day_uq" ON "campaign_run" ("campaign_id","local_date") WHERE local_date is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_restaurant_email_uq" ON "customer" ("restaurant_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_restaurant_phone_uq" ON "customer" ("restaurant_id","phone");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_unsubscribe_token_uq" ON "customer" ("unsubscribe_token");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_referral_code_uq" ON "customer" ("referral_code");--> statement-breakpoint
CREATE INDEX "customer_restaurant_created_idx" ON "customer" ("restaurant_id","created_at");--> statement-breakpoint
CREATE INDEX "customer_partner_idx" ON "customer" ("partner_id") WHERE partner_id is not null;--> statement-breakpoint
CREATE INDEX "customer_referred_by_idx" ON "customer" ("referred_by_customer_id") WHERE referred_by_customer_id is not null;--> statement-breakpoint
CREATE INDEX "customer_birthday_idx" ON "customer" ("restaurant_id","birthday_month","birthday_day") WHERE birthday_month is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "demo_lead_email_uq" ON "demo_lead" ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "message_offer_claim_uq" ON "message" ("offer_id","kind","channel") WHERE kind <> 'welcome';--> statement-breakpoint
CREATE UNIQUE INDEX "message_run_claim_uq" ON "message" ("run_id","customer_id","channel") WHERE run_id is not null;--> statement-breakpoint
CREATE INDEX "message_offer_kind_idx" ON "message" ("offer_id","kind");--> statement-breakpoint
CREATE INDEX "message_restaurant_created_idx" ON "message" ("restaurant_id","created_at");--> statement-breakpoint
CREATE INDEX "message_failed_idx" ON "message" ("restaurant_id","created_at") WHERE status = 'failed';--> statement-breakpoint
CREATE INDEX "message_pending_idx" ON "message" ("created_at") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "message_provider_idx" ON "message" ("provider_id") WHERE provider_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_token_uq" ON "offer" ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "offer_customer_send_uq" ON "offer" ("customer_id",coalesce("run_id", "reward_id", "campaign_id"));--> statement-breakpoint
CREATE INDEX "offer_customer_idx" ON "offer" ("customer_id");--> statement-breakpoint
CREATE INDEX "offer_restaurant_issued_idx" ON "offer" ("restaurant_id","issued_at");--> statement-breakpoint
CREATE INDEX "offer_unclicked_issued_idx" ON "offer" ("issued_at") WHERE clicked_at is null;--> statement-breakpoint
CREATE INDEX "offer_engaged_idx" ON "offer" (least("clicked_at", "redeemed_at")) WHERE clicked_at is not null or redeemed_at is not null;--> statement-breakpoint
CREATE INDEX "offer_chosen_item_idx" ON "offer" ("chosen_item_id") WHERE chosen_item_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_item_offer_template_uq" ON "offer_item" ("offer_id","template_id");--> statement-breakpoint
CREATE INDEX "offer_item_template_idx" ON "offer_item" ("template_id");--> statement-breakpoint
CREATE INDEX "offer_template_restaurant_idx" ON "offer_template" ("restaurant_id");--> statement-breakpoint
CREATE INDEX "offer_template_campaign_idx" ON "offer_template" ("campaign_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_restaurant_key_uq" ON "partner" ("restaurant_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_reward_friend_uq" ON "referral_reward" ("friend_id");--> statement-breakpoint
CREATE INDEX "referral_reward_referrer_idx" ON "referral_reward" ("referrer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "restaurant_slug_uq" ON "restaurant" ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "restaurant_member_user_restaurant_uq" ON "restaurant_member" ("user_id","restaurant_id");--> statement-breakpoint
CREATE INDEX "restaurant_member_restaurant_idx" ON "restaurant_member" ("restaurant_id");--> statement-breakpoint
CREATE INDEX "review_count_restaurant_created_idx" ON "review_count_entry" ("restaurant_id","created_at");--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" ("user_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_template_id_offer_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "offer_template"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "campaign_run" ADD CONSTRAINT "campaign_run_campaign_id_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaign"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_partner_id_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partner"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_referred_by_customer_id_customer_id_fkey" FOREIGN KEY ("referred_by_customer_id") REFERENCES "customer"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_customer_id_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_offer_id_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offer"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_campaign_id_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaign"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_run_campaign_fk" FOREIGN KEY ("run_id","campaign_id") REFERENCES "campaign_run"("id","campaign_id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_customer_id_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_campaign_id_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaign"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_reward_id_referral_reward_id_fkey" FOREIGN KEY ("reward_id") REFERENCES "referral_reward"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_chosen_item_id_offer_item_id_fkey" FOREIGN KEY ("chosen_item_id") REFERENCES "offer_item"("id");--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_run_campaign_fk" FOREIGN KEY ("run_id","campaign_id") REFERENCES "campaign_run"("id","campaign_id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "offer_item" ADD CONSTRAINT "offer_item_offer_id_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offer"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "offer_item" ADD CONSTRAINT "offer_item_template_id_offer_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "offer_template"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "offer_template" ADD CONSTRAINT "offer_template_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "offer_template" ADD CONSTRAINT "offer_template_campaign_id_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaign"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "partner" ADD CONSTRAINT "partner_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "referral_reward" ADD CONSTRAINT "referral_reward_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "referral_reward" ADD CONSTRAINT "referral_reward_campaign_id_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaign"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "referral_reward" ADD CONSTRAINT "referral_reward_referrer_id_customer_id_fkey" FOREIGN KEY ("referrer_id") REFERENCES "customer"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "referral_reward" ADD CONSTRAINT "referral_reward_friend_id_customer_id_fkey" FOREIGN KEY ("friend_id") REFERENCES "customer"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "restaurant_member" ADD CONSTRAINT "restaurant_member_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "restaurant_member" ADD CONSTRAINT "restaurant_member_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "review_count_entry" ADD CONSTRAINT "review_count_entry_restaurant_id_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;