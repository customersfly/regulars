-- Better Auth 1.7 keys an account on ("issuer", "account_id") instead of
-- ("provider_id", "account_id"), and reads the new column on every credential
-- lookup, so the column has to exist and be filled before 1.7 serves a request.
--
-- Hand-written rather than the generated `ADD COLUMN ... NOT NULL`, which
-- Postgres rejects on any table with rows. Nullable first, backfill, then the
-- constraint — the order the 1.7 upgrade guide prescribes.
ALTER TABLE "account" ADD COLUMN "issuer" text;--> statement-breakpoint
-- The only accounts this app has ever created are the per-restaurant staff
-- credentials (auth.ts enables no social provider), and the guide's issuer for
-- a credential account is the synthetic `local:credential`, with "account_id"
-- staying the user id it already holds. Deliberately narrow: were a row of any
-- other provider to exist, the SET NOT NULL below fails loudly instead of the
-- backfill guessing an issuer for it — the guide is explicit that an issuer is
-- never derived, it is chosen per provider.
UPDATE "account" SET "issuer" = 'local:credential' WHERE "provider_id" = 'credential';--> statement-breakpoint
ALTER TABLE "account" ALTER COLUMN "issuer" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "account_issuer_accountId_uidx" ON "account" USING btree ("issuer","account_id");
