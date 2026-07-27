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

// Store instants as timestamptz so they round-trip exactly regardless of the
// process's local zone. Plain `timestamp` (without tz) is parsed in local time
// on read, which shifts the instant by the server's offset and corrupts
// end-of-day offer expiry dates.
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const restaurant = pgTable('restaurant', {
  id: text('id').primaryKey().$defaultFn(uuid),
  name: text('name').notNull(),
  // Immutable once set — it is printed on the table QR codes. Reserved values
  // live in RESERVED_SLUGS (src/lib/server/validation.ts), the single list.
  slug: text('slug').notNull().unique(),
  codePrefix: text('code_prefix').notNull(),
  offerDescription: text('offer_description').notNull(),
  offerExpiryDays: integer('offer_expiry_days').notNull().default(30),
  avgCheckCents: integer('avg_check_cents').notNull().default(0),
  // IANA timezone; offers expire at end of day here and every offer date is
  // rendered in it.
  timezone: text('timezone').notNull().default('UTC'),
  // R2 object key for the uploaded logo, served from /logos/<key>. Null falls
  // back to a generic icon on the guest-facing pages.
  logoKey: text('logo_key'),
  // Where review requests send the guest. Built from googlePlaceId at
  // provisioning time, but editable — a restaurant may prefer its own link.
  googleReviewUrl: text('google_review_url'),
  // Reply-To on guest-facing email, so a guest who replies reaches the
  // restaurant rather than the send-only sending address.
  contactEmail: text('contact_email'),
  // Google Places (New) place ID, captured when the admin picks the restaurant
  // from search. Kept so review counts can later be refreshed from the Places
  // API instead of typed in by hand.
  googlePlaceId: text('google_place_id'),
  // When set, every automated send for this restaurant is suppressed — the
  // signup page stays live and keeps recording customers, offers and consent.
  pausedAt: ts('paused_at'),
  // Every reporting/export/metrics query must exclude isDemo restaurants
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: ts('created_at').defaultNow().notNull()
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
    // Required at signup and validated to E.164 before insert (the raw text is
    // what's stored; normalization happens again at send time).
    phone: text('phone').notNull(),
    birthdayMonth: integer('birthday_month'),
    birthdayDay: integer('birthday_day'),
    // Consent and opt-out are paired per channel: <channel>ConsentAt records
    // the opt-in, <channel>OptedOutAt the revocation. "Opted out" rather than
    // "unsubscribed" because it has to cover both an unsubscribe click and a
    // STOP reply, and neither channel's word fits the other.
    //
    // Both consent columns hold the *most recent* opt-in, refreshed whenever a
    // re-submitted signup form re-subscribes the customer. The original moment
    // isn't lost: consent is required to join and one tick covers both
    // channels, so createdAt below IS the first consent, for both of them.
    emailConsentAt: ts('email_consent_at').notNull(),
    // Email opt-out. Every automated email must skip them; texts are governed
    // by smsOptedOutAt instead, since each channel opts out through its own
    // native mechanism (unsubscribe link vs replying STOP).
    emailOptedOutAt: ts('email_opted_out_at'),
    // Consent to be texted. Separate from emailConsentAt: consent to email is
    // not consent to SMS, and TCPA wants the opt-in for texts recorded in its
    // own right. Null means "never ticked the box".
    smsConsentAt: ts('sms_consent_at'),
    // SMS opt-out — purely a cache of Twilio's block list, set from error 21610
    // when a send is rejected because the recipient replied STOP. Twilio is the
    // source of truth and enforces the block itself; this only saves us the
    // rejected call. Nothing else writes it, deliberately: a second, app-only
    // way to stop texts would make this a thing to reason about rather than a
    // cache that can be safely wrong.
    smsOptedOutAt: ts('sms_opted_out_at'),
    // Stable per-customer token for the unsubscribe link. Named for the email
    // convention and the public /unsubscribe route it points at, though the
    // page it opens now manages both channels.
    unsubscribeToken: text('unsubscribe_token').notNull().unique(),
    // Signup moment, and therefore the first consent on both channels — the row
    // only exists because someone ticked the required box. The consent columns
    // above move on re-subscribe; this one never does.
    createdAt: ts('created_at').defaultNow().notNull(),
    updatedAt: ts('updated_at')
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
    issuedAt: ts('issued_at').defaultNow().notNull(),
    expiresAt: ts('expires_at').notNull(),
    welcomeSentAt: ts('welcome_sent_at'),
    welcomeSmsSentAt: ts('welcome_sms_sent_at'),
    // Twilio message SID. Acceptance is not delivery — carrier filtering and
    // unverified-sender rejections land afterwards, and with no status callback
    // (functional spec §4) this SID is the only handle for looking a send up in
    // the Twilio console.
    welcomeSmsSid: text('welcome_sms_sid'),
    // Last SMS failure as "<code>: <message>", for the same reason.
    welcomeSmsError: text('welcome_sms_error'),
    // null = not yet redeemed; one-time redemption is enforced by a
    // conditional UPDATE ... WHERE redeemed_at IS NULL
    redeemedAt: ts('redeemed_at'),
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
export const demoLead = pgTable(
  'demo_lead',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    name: text('name').notNull(),
    email: text('email').notNull(),
    createdAt: ts('created_at').defaultNow().notNull(),
    // Set once the notification email to CustomersFly succeeds
    notifiedAt: ts('notified_at')
  },
  (table) => [
    // One lead per email — makes capture race-safe (insert ... on conflict do
    // nothing) so concurrent submits can't duplicate the row or its notification.
    uniqueIndex('demo_lead_email_uq').on(table.email)
  ]
);

// Fixed-window rate limiting; key is namespaced, e.g. "send:demo:ip:1.2.3.4"
export const rateLimit = pgTable('rate_limit', {
  key: text('key').primaryKey(),
  windowStart: ts('window_start').notNull(),
  count: integer('count').notNull()
});

export * from './auth.schema';
