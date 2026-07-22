import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	pgTable,
	text,
	timestamp,
	uniqueIndex
} from 'drizzle-orm/pg-core';

const uuid = () => crypto.randomUUID();

export const restaurant = pgTable('restaurant', {
	id: text('id').primaryKey().$defaultFn(uuid),
	name: text('name').notNull(),
	// Reserved slugs (never valid for a restaurant): demo, offer, redeem, login, account
	slug: text('slug').notNull().unique(),
	codePrefix: text('code_prefix').notNull(),
	offerDescription: text('offer_description').notNull(),
	offerExpiryDays: integer('offer_expiry_days').notNull().default(30),
	avgCheckCents: integer('avg_check_cents').notNull().default(0),
	// Every reporting/export/metrics query must exclude isDemo restaurants
	isDemo: boolean('is_demo').notNull().default(false),
	createdAt: timestamp('created_at').defaultNow().notNull()
});

export const customer = pgTable(
	'customer',
	{
		id: text('id').primaryKey().$defaultFn(uuid),
		restaurantId: text('restaurant_id')
			.notNull()
			.references(() => restaurant.id, { onDelete: 'cascade' }),
		firstName: text('first_name').notNull(),
		// Always lowercased before insert/lookup
		email: text('email').notNull(),
		phone: text('phone'),
		birthdayMonth: integer('birthday_month'),
		birthdayDay: integer('birthday_day'),
		consentAt: timestamp('consent_at').notNull(),
		createdAt: timestamp('created_at').defaultNow().notNull(),
		updatedAt: timestamp('updated_at')
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull()
	},
	(table) => [
		uniqueIndex('customer_restaurant_email_uq').on(table.restaurantId, table.email),
		index('customer_restaurantId_idx').on(table.restaurantId),
		index('customer_createdAt_idx').on(table.createdAt),
		// Birthday is month + day only (no year). Both null, or a real calendar
		// date — Feb 29 allowed since there is no year. Backstops app validation.
		check(
			'customer_birthday_valid',
			sql`(${table.birthdayMonth} is null and ${table.birthdayDay} is null) or (${table.birthdayMonth} between 1 and 12 and ${table.birthdayDay} between 1 and case ${table.birthdayMonth} when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end)`
		)
	]
);

export const offer = pgTable(
	'offer',
	{
		id: text('id').primaryKey().$defaultFn(uuid),
		// Unguessable token for the hosted offer URL
		token: text('token').notNull().unique(),
		restaurantId: text('restaurant_id')
			.notNull()
			.references(() => restaurant.id, { onDelete: 'cascade' }),
		customerId: text('customer_id')
			.notNull()
			.references(() => customer.id, { onDelete: 'cascade' }),
		// Globally unique: the redemption page looks up by bare code
		code: text('code').notNull().unique(),
		// Snapshot of the restaurant's offer description at issue time
		description: text('description').notNull(),
		issuedAt: timestamp('issued_at').defaultNow().notNull(),
		expiresAt: timestamp('expires_at').notNull(),
		welcomeSentAt: timestamp('welcome_sent_at'),
		// null = not yet redeemed; one-time redemption is enforced by a
		// conditional UPDATE ... WHERE redeemed_at IS NULL
		redeemedAt: timestamp('redeemed_at'),
		checkAmountCents: integer('check_amount_cents')
	},
	(table) => [
		index('offer_customerId_idx').on(table.customerId),
		index('offer_restaurantId_idx').on(table.restaurantId),
		// One live offer per customer, enforced at the database level: a partial
		// unique index over un-redeemed offers. Redeemed offers drop out, so a
		// customer can be issued a fresh one only after the previous is used.
		uniqueIndex('offer_customer_active_uq')
			.on(table.customerId)
			.where(sql`redeemed_at is null`)
	]
);

// Demo sales leads ("I run a restaurant" opt-ins). Kept separate from demo
// customer data and never purged.
export const demoLead = pgTable('demo_lead', {
	id: text('id').primaryKey().$defaultFn(uuid),
	name: text('name').notNull(),
	email: text('email').notNull(),
	createdAt: timestamp('created_at').defaultNow().notNull(),
	// Set once the notification email to CustomersFly succeeds
	notifiedAt: timestamp('notified_at')
});

// Fixed-window rate limiting; key is namespaced, e.g. "send:demo:ip:1.2.3.4"
export const rateLimit = pgTable('rate_limit', {
	key: text('key').primaryKey(),
	windowStart: timestamp('window_start').notNull(),
	count: integer('count').notNull()
});

export * from './auth.schema';
