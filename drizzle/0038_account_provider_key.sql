-- Better Auth 1.7.3 restored the 1.6 account key: an account is again
-- ("provider_id", "account_id"), and `issuer`, which 0026 added for 1.7.0 to
-- 1.7.2, is no longer written by any insert. The column was NOT NULL, so left
-- in place it would reject every account the admin plugin creates, and the
-- startup schema check 1.7.3 added refuses to serve auth while the Drizzle
-- schema still declares it. `auth generate` now emits no `issuer` at all, so
-- this drops it rather than relaxing it; the guide's order, index before column.
--
-- CI migrates before it deploys. For that minute the old code cannot create an
-- account; sign-in never touches the column. No backfill is needed.
DROP INDEX "account_issuer_accountId_uidx";--> statement-breakpoint
ALTER TABLE "account" DROP COLUMN "issuer";