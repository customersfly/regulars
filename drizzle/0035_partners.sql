-- Hand-edited after generation, as 0029, 0031 and 0034 were: IF NOT EXISTS on
-- both indexes so an operator may build either by hand with CONCURRENTLY before
-- the deploy (docs/provisioning.md), and the lock_timeout fuse around the lot.
--
-- Nothing here can fail on existing rows. `partner` is new, and
-- `customer.partner_id` is nullable with no default, so ADD COLUMN is
-- metadata-only and no table is rewritten. Every existing guest reads as
-- having joined direct, which is true: no partner code existed before this.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "partner" (
	"id" text PRIMARY KEY NOT NULL,
	"restaurant_id" text NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"qr_pdf_key" text,
	"qr_pdf_uploaded_at" timestamp with time zone,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "partner_id" text;--> statement-breakpoint
ALTER TABLE "partner" ADD CONSTRAINT "partner_restaurant_id_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "partner_restaurant_key_uq" ON "partner" USING btree ("restaurant_id","key");--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_partner_id_partner_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_partner_idx" ON "customer" USING btree ("partner_id") WHERE partner_id is not null;--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
