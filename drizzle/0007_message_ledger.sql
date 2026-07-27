-- Hand-written backfill: move the per-offer delivery stamps into the ledger
-- BEFORE dropping them. Same transaction, so the history can't be lost to a
-- half-applied migration.
-- Successful welcome emails. The old schema recorded no failures on this
-- channel, so every stamped row was a success.
INSERT INTO "message" ("id", "restaurant_id", "customer_id", "offer_id", "campaign_id",
                       "channel", "kind", "recipient", "status", "sent_at", "created_at")
SELECT gen_random_uuid()::text, o."restaurant_id", o."customer_id", o."id", o."campaign_id",
       'email', 'initial', c."email", 'sent', o."welcome_sent_at", o."welcome_sent_at"
FROM "offer" o JOIN "customer" c ON c."id" = o."customer_id"
WHERE o."welcome_sent_at" IS NOT NULL;--> statement-breakpoint
-- Welcome texts, which did record both outcomes: a SID means Twilio accepted
-- it, an error without a stamp means the create call failed.
INSERT INTO "message" ("id", "restaurant_id", "customer_id", "offer_id", "campaign_id",
                       "channel", "kind", "recipient", "status", "sent_at", "provider_id",
                       "error", "created_at")
SELECT gen_random_uuid()::text, o."restaurant_id", o."customer_id", o."id", o."campaign_id",
       'sms', 'initial', c."phone",
       CASE WHEN o."welcome_sms_sent_at" IS NOT NULL THEN 'sent' ELSE 'failed' END,
       o."welcome_sms_sent_at", o."welcome_sms_sid", o."welcome_sms_error",
       COALESCE(o."welcome_sms_sent_at", o."issued_at")
FROM "offer" o JOIN "customer" c ON c."id" = o."customer_id"
WHERE o."welcome_sms_sent_at" IS NOT NULL OR o."welcome_sms_error" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "welcome_sent_at";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "welcome_sms_sent_at";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "welcome_sms_sid";--> statement-breakpoint
ALTER TABLE "offer" DROP COLUMN "welcome_sms_error";