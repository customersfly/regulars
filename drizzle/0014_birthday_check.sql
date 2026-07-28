ALTER TABLE "customer" DROP CONSTRAINT "customer_birthday_valid";--> statement-breakpoint
-- Hand-added: ADD CONSTRAINT validates every existing row, so a half-filled
-- birthday already on file would fail this migration against a database we
-- cannot inspect first. Nothing is lost by clearing it — one column without
-- the other is not a date, and both the admin list and the CSV already render
-- a half pair as no birthday at all.
UPDATE "customer" SET "birthday_month" = null, "birthday_day" = null
WHERE ("birthday_month" IS NULL) <> ("birthday_day" IS NULL);--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_birthday_valid" CHECK (("customer"."birthday_month" is null) = ("customer"."birthday_day" is null) and ("customer"."birthday_month" is null or ("customer"."birthday_month" between 1 and 12 and "customer"."birthday_day" between 1 and case "customer"."birthday_month" when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end)));