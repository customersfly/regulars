ALTER TABLE "customer" ADD COLUMN "sms_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "sms_opted_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "offer" ADD COLUMN "welcome_sms_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "offer" ADD COLUMN "welcome_sms_sid" text;--> statement-breakpoint
ALTER TABLE "offer" ADD COLUMN "welcome_sms_error" text;