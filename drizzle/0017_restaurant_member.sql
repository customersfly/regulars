CREATE TABLE "restaurant_member" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"restaurant_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "restaurant_member" ADD CONSTRAINT "restaurant_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_member" ADD CONSTRAINT "restaurant_member_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "restaurant_member_user_restaurant_uq" ON "restaurant_member" USING btree ("user_id","restaurant_id");--> statement-breakpoint
CREATE INDEX "restaurant_member_restaurant_idx" ON "restaurant_member" USING btree ("restaurant_id");--> statement-breakpoint
-- Hand-added, and it has to sit here: every existing account's restaurant
-- becomes its first membership, and that has to happen while the column it
-- reads still exists. drizzle-kit will not interleave a data statement between
-- its own schema ones.
--
-- The join is doing real work rather than decorating the WHERE. `restaurant_id`
-- carried no foreign key, so an account can be pointing at a restaurant that
-- was deleted out from under it — precisely the bug this table exists to make
-- impossible. Those rows are skipped: the new foreign key would reject them
-- anyway, and the account survives with no memberships, which is an honest
-- description of what it could already reach.
INSERT INTO "restaurant_member" ("id", "user_id", "restaurant_id")
SELECT gen_random_uuid(), u."id", u."restaurant_id"
FROM "user" u
JOIN "restaurant" r ON r."id" = u."restaurant_id"
WHERE u."restaurant_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "restaurant_id";