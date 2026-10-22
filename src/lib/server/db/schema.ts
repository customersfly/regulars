import { sql } from 'drizzle-orm';
import type { Redemption } from '../../redemption';
import { user } from './auth.schema.ts';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  type AnyPgColumn
} from 'drizzle-orm/pg-core';

const uuid = () => crypto.randomUUID();

// timestamptz, so instants round-trip regardless of the process's local zone.
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const restaurant = pgTable(
  'restaurant',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    name: text('name').notNull(),
    // Immutable once set: it is printed on the QR codes. Reserved values are RESERVED_SLUGS.
    slug: text('slug').notNull().unique(),
    // IANA zone; every date this restaurant sees is rendered in it.
    timezone: text('timezone').notNull().default('UTC'),
    // R2 key of the uploaded logo; null falls back to a monogram.
    logoKey: text('logo_key'),
    // R2 key of the printable table-card PDF an admin uploaded; null means none yet.
    qrPdfKey: text('qr_pdf_key'),
    qrPdfUploadedAt: ts('qr_pdf_uploaded_at'),
    googleReviewUrl: text('google_review_url'),
    // Where the online door lands unless the offer carries its own link. Required on the form
    // whenever `redemption` includes online; /go answers 404 for an online-only restaurant without it.
    orderingUrl: text('ordering_url'),
    // E.164. Set, it adds a "Call to order" door (a `?/call` form whose tap dials) beside the
    // online door; null means none. Owner-edited like `orderingUrl`; it follows the online door's mode.
    orderingPhone: text('ordering_phone'),
    // Admin-set; owners see it read-only, since it changes what every link already in an inbox does.
    redemption: text('redemption').$type<Redemption>().notNull().default('online'),
    // Reply-To on guest-facing email; the sending address is send-only.
    contactEmail: text('contact_email'),
    // Key into GUEST_ACCENTS (`$lib/guest-accent`), never a free colour. Null is the house amber.
    accent: text('accent'),
    // Google Places (New) place id, used to refresh review counts.
    googlePlaceId: text('google_place_id'),
    // Postal address in the guest email footer (CAN-SPAM). Null falls back to COMPANY_ADDRESS.
    address: text('address'),
    // When set, every automated send is suppressed; the signup page stays live.
    pausedAt: ts('paused_at'),
    // Every reporting/export/metrics query must exclude demo restaurants.
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    check('restaurant_redemption_valid', sql`${table.redemption} in ('online', 'in-store', 'both')`)
  ]
);

export type Restaurant = typeof restaurant.$inferSelect;

export const customer = pgTable(
  'customer',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    // Full name as typed; greetings take the first word through `$lib/guest-name`.
    name: text('name').notNull(),
    // Always lowercased before insert/lookup.
    email: text('email').notNull(),
    // E.164 since migration 0031; older rows may hold the raw text.
    phone: text('phone').notNull(),
    birthdayMonth: integer('birthday_month'),
    birthdayDay: integer('birthday_day'),
    // Most recent opt-in per channel. A subscribed guest re-submitting moves both; an opted-out
    // guest re-submitting moves neither; /resubscribe moves emailConsentAt alone. `createdAt` is
    // the first consent on both channels, since consent is required to join.
    emailConsentAt: ts('email_consent_at').notNull(),
    // The state every automated email filters on. Nothing sits under it, so only the tokenised
    // /resubscribe link may clear it.
    emailOptedOutAt: ts('email_opted_out_at'),
    // Null means "never ticked the box".
    smsConsentAt: ts('sms_consent_at'),
    // A cache of Twilio's block list, set from error 21610. Twilio enforces the block itself, so
    // this may be wrong in either direction; nothing else writes it.
    smsOptedOutAt: ts('sms_opted_out_at'),
    // Stable per-customer token, authenticating /unsubscribe and /resubscribe alike.
    unsubscribeToken: text('unsubscribe_token').notNull().unique(),
    createdAt: ts('created_at').defaultNow().notNull(),
    updatedAt: ts('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    // The partner code scanned to join; written on insert only, never on a re-submit.
    partnerId: text('partner_id').references((): AnyPgColumn => partner.id, {
      onDelete: 'set null'
    }),
    // The public half of this guest's referral link (`/r/{code}`). Meant to be shared, so it is
    // never the offer or unsubscribe token. A database default, not `$defaultFn`: the migration
    // runs before the deploy, and the old code's inserts must keep working in between.
    referralCode: text('referral_code')
      .notNull()
      .default(sql`left(replace(gen_random_uuid()::text, '-', ''), 12)`),
    // The guest whose link this one joined through; written on insert only, like `partnerId`,
    // and never alongside it: a referral beats a partner code.
    referredByCustomerId: text('referred_by_customer_id').references(
      (): AnyPgColumn => customer.id,
      { onDelete: 'set null' }
    )
  },
  (table) => [
    uniqueIndex('customer_restaurant_email_uq').on(table.restaurantId, table.email),
    index('customer_partner_idx')
      .on(table.partnerId)
      .where(sql`partner_id is not null`),
    uniqueIndex('customer_referral_code_uq').on(table.referralCode),
    // The reward scan's way in: friends, never the whole list.
    index('customer_referred_by_idx')
      .on(table.referredByCustomerId)
      .where(sql`referred_by_customer_id is not null`),
    // One guest per number per restaurant. The signup flow's 23505 handler treats any
    // unique violation on this table as a double submit, this index and the email's included.
    uniqueIndex('customer_restaurant_phone_uq').on(table.restaurantId, table.phone),
    index('customer_restaurant_created_idx').on(table.restaurantId, table.createdAt),
    index('customer_createdAt_idx').on(table.createdAt),
    index('customer_birthday_idx')
      .on(table.restaurantId, table.birthdayMonth, table.birthdayDay)
      .where(sql`birthday_month is not null`),
    // Month and day both null or both a real calendar date (Feb 29 allowed, no year). The
    // leading equality is what rejects a half-filled pair: a CHECK only fails on explicit FALSE.
    check(
      'customer_birthday_valid',
      sql`(${table.birthdayMonth} is null) = (${table.birthdayDay} is null) and (${table.birthdayMonth} is null or (${table.birthdayMonth} between 1 and 12 and ${table.birthdayDay} between 1 and case ${table.birthdayMonth} when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end))`
    )
  ]
);

/** A place outside the restaurant where its signup code hangs, told apart by `?via={key}`. */
export const partner = pgTable(
  'partner',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // Immutable once created: it is printed.
    key: text('key').notNull(),
    qrPdfKey: text('qr_pdf_key'),
    qrPdfUploadedAt: ts('qr_pdf_uploaded_at'),
    // Retired, never deleted; a retired code still credits its partner.
    retiredAt: ts('retired_at'),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [uniqueIndex('partner_restaurant_key_uq').on(table.restaurantId, table.key)]
);

/**
 * Reusable offer text. An automation owns an ordered set of these through `campaignId`; a
 * library template has none and is attached to a broadcast by `campaign.templateId`.
 */
export const offerTemplate = pgTable(
  'offer_template',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    // The owning automation, null for a library template. Points this way so an automation can
    // own several. CASCADE because a campaign is only deleted with its restaurant.
    campaignId: text('campaign_id').references((): AnyPgColumn => campaign.id, {
      onDelete: 'cascade'
    }),
    // Order within the set. Not unique per campaign: a swap would refuse its intermediate state.
    position: integer('position').notNull().default(0),
    // Retired, never deleted: `offer_item.template_id` is RESTRICT and the per-offer figures
    // are this template's history.
    retiredAt: ts('retired_at'),
    // Admin-facing label, not shown to guests.
    name: text('name').notNull(),
    description: text('description').notNull(),
    // Literal code the POS honours. Uppercase A-Z/0-9/dash, max 16 (it spends SMS septets).
    promoCode: text('promo_code'),
    // This offer's own online destination; null falls back to `restaurant.orderingUrl`.
    orderingUrl: text('ordering_url'),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    index('offer_template_restaurant_idx').on(table.restaurantId),
    index('offer_template_campaign_idx').on(table.campaignId, table.position)
  ]
);

/**
 * Every offer comes from a campaign, the welcome offer included: each restaurant owns a
 * permanent `type = 'welcome'` row.
 */
export const campaign = pgTable(
  'campaign',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    // 'welcome' | 'birthday' | 'referral' | 'broadcast'.
    type: text('type').notNull(),
    name: text('name').notNull(),
    // A broadcast's attached offer (null = announcement). Null on every automation row,
    // enforced by the CHECK below; an automation's offers hang off `offer_template.campaign_id`.
    templateId: text('template_id').references(() => offerTemplate.id, {
      onDelete: 'restrict'
    }),
    // 'email' | 'sms' | 'both'. The one answer to "does this campaign text?"; per-recipient
    // eligibility is still decided per channel on top of it.
    channels: text('channels').notNull().default('email'),
    // What the reminder stage sends on. Its own column because turning the welcome text on must
    // not turn an unprompted reminder on days later.
    reminderChannels: text('reminder_channels').notNull().default('email'),
    // What the review-request stage sends on. Separate from `reminderChannels` because the two
    // defaults point in opposite directions.
    reviewChannels: text('review_channels').notNull().default('both'),
    // Composed broadcasts only.
    subject: text('subject'),
    body: text('body'),
    // Written separately rather than derived from `body`: one GSM-7 segment holds a sentence.
    smsBody: text('sms_body'),
    // 'active' for automations; a broadcast's states are in the CHECK below.
    status: text('status').notNull().default('draft'),
    // Referral campaigns only: how many rewards one guest may earn. Null reads as the default.
    rewardCap: integer('reward_cap'),
    scheduledFor: ts('scheduled_for'),
    sentAt: ts('sent_at'),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    index('campaign_restaurantId_idx').on(table.restaurantId),
    uniqueIndex('campaign_referral_uq')
      .on(table.restaurantId)
      .where(sql`type = 'referral'`),
    check(
      'campaign_reward_cap_valid',
      sql`${table.rewardCap} is null or ${table.rewardCap} between 1 and 50`
    ),
    // One welcome campaign per restaurant, which is what makes the offer index below mean "one
    // welcome offer per guest".
    uniqueIndex('campaign_welcome_uq')
      .on(table.restaurantId)
      .where(sql`type = 'welcome'`),
    uniqueIndex('campaign_birthday_uq')
      .on(table.restaurantId)
      .where(sql`type = 'birthday'`),
    // Serves both of the drain's per-minute scans: due schedules and `sending` with no live run.
    index('campaign_due_idx').on(table.status, table.scheduledFor),
    check(
      'campaign_broadcast_status_valid',
      sql`${table.type} <> 'broadcast' or ${table.status} in ('draft','scheduled','sending','sent','cancelled')`
    ),
    check(
      'campaign_template_broadcast_only',
      sql`${table.type} = 'broadcast' or ${table.templateId} is null`
    )
  ]
);

/**
 * One execution of a fan-out. It exists so a run can be named: `message.runId` separates "this
 * run already reached Alice" from "Alice has been reached before", which a perpetual campaign
 * row cannot. See docs/decisions.md, "A broadcast is a campaign_run".
 */
export const campaignRun = pgTable(
  'campaign_run',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    // 'running' | 'done' | 'cancelled'.
    status: text('status').notNull().default('running'),
    // The denominator, measured when the run started; the audience is frozen at `startedAt`.
    plannedRecipients: integer('planned_recipients').notNull().default(0),
    // A daily automation's local date (`2026-07-30`), `{referrerId}:{friendId}` for a referral
    // reward, null for a broadcast. Without it a second tick after a `done` run would create a
    // second run for the same key and mail everyone twice.
    runKey: text('run_key'),
    startedAt: ts('started_at').defaultNow().notNull(),
    finishedAt: ts('finished_at')
  },
  (table) => [
    // At most one live run per campaign; what makes `ensureRun` idempotent under concurrent ticks.
    uniqueIndex('campaign_run_live_uq')
      .on(table.campaignId)
      .where(sql`status = 'running'`),
    uniqueIndex('campaign_run_key_uq')
      .on(table.campaignId, table.runKey)
      .where(sql`run_key is not null`),
    // Target of the composite foreign keys on `offer` and `message`.
    unique('campaign_run_id_campaign_uq').on(table.id, table.campaignId)
  ]
);

export const offer = pgTable(
  'offer',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    // Unguessable; the /go/{token} link and the guest's only credential.
    token: text('token').notNull().unique(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    customerId: text('customer_id')
      .notNull()
      .references(() => customer.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    // Which fan-out execution issued this; null for the welcome offer.
    runId: text('run_id'),
    // First tap of the online door, first click wins. Written with `chosenItemId` in one statement.
    clickedAt: ts('clicked_at'),
    // First tap of the call door (its `?/call` form), first wins. A call is also a click: the same
    // statement writes `clickedAt` and `chosenItemId`, so the use rule needs no new case.
    calledAt: ts('called_at'),
    // The guest's "Redeem in store" tap, written once by a conditional UPDATE that also records
    // the pick. Never frees `offer_customer_active_uq`: a spent gift is not a vacated slot.
    redeemedAt: ts('redeemed_at'),
    // The gift the guest picked, written by the same UPDATE that stamps a door, so it is non-null
    // exactly when the offer is engaged. A single-gift offer is not picked at issue. NO ACTION:
    // an item goes only with its offer, by cascade, and deleting a picked item alone is a fault.
    chosenItemId: text('chosen_item_id').references((): AnyPgColumn => offerItem.id),
    issuedAt: ts('issued_at').defaultNow().notNull()
    // What the guest was given lives in `offer_item`; delivery lives in `message`.
  },
  (table) => [
    index('offer_customerId_idx').on(table.customerId),
    index('offer_restaurant_issued_idx').on(table.restaurantId, table.issuedAt),
    // The hourly sequence's global scans, ordered to match the `order by` so a page is a range
    // seek. Partial on the state each query requires. `offer_unclicked_issued_idx` is a superset
    // of the reminder's predicate; tighten it if the reminder scan slows. `offer_engaged_idx`
    // keys on `firstUsedAt` in use-rule.ts.
    index('offer_unclicked_issued_idx')
      .on(table.issuedAt)
      .where(sql`clicked_at is null`),
    index('offer_clicked_idx')
      .on(table.clickedAt)
      .where(sql`clicked_at is not null`),
    index('offer_engaged_idx')
      .on(sql`least(${table.clickedAt}, ${table.redeemedAt})`)
      .where(sql`clicked_at is not null or redeemed_at is not null`),
    // Referencing side of `chosen_item_id`; without it every item delete scans `offer`.
    index('offer_chosen_item_idx')
      .on(table.chosenItemId)
      .where(sql`chosen_item_id is not null`),
    // One offer per customer per send, forever: nothing frees the slot, so a re-drop needs a new
    // run. Keyed on the run rather than the campaign so a yearly automation's second year cannot
    // collide with its first. `issueOrAdopt` inserts `on conflict do nothing` against it.
    uniqueIndex('offer_customer_active_uq').on(
      table.customerId,
      sql`coalesce(${table.runId}, ${table.campaignId})`
    ),
    // An offer can never cite a run belonging to a different campaign. MATCH SIMPLE leaves this
    // inert while `run_id` is null.
    foreignKey({
      columns: [table.runId, table.campaignId],
      foreignColumns: [campaignRun.id, campaignRun.campaignId],
      name: 'offer_run_campaign_fk'
    }).onDelete('restrict')
  ]
);

/**
 * One gift inside an offer. The offer is the guest's grant (one token, one link, one slot); these
 * are what it offers, and the guest picks one. Several rows here rather than several offers
 * because the offer row is what every index, window and claim keys on.
 */
export const offerItem = pgTable(
  'offer_item',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    offerId: text('offer_id')
      .notNull()
      .references(() => offer.id, { onDelete: 'cascade' }),
    // RESTRICT is what makes "retire, never delete" the only way to withdraw a template.
    templateId: text('template_id')
      .notNull()
      .references(() => offerTemplate.id, { onDelete: 'restrict' }),
    // The template's position at issue, so the guest's page keeps its order after a reorder.
    position: integer('position').notNull().default(0),
    // Snapshots of the template at issue time: retries re-render from these, and the guest gets
    // what they were promised even after the template changes.
    description: text('description').notNull(),
    promoCode: text('promo_code'),
    // Null means the restaurant's ordering page, read live (a 302, never a 301).
    orderingUrl: text('ordering_url')
    // Nothing is stamped here; the pick and its engagement are the offer's columns.
  },
  (table) => [
    // One gift per template per offer, which makes topping an offer up idempotent.
    uniqueIndex('offer_item_offer_template_uq').on(table.offerId, table.templateId),
    index('offer_item_template_idx').on(table.templateId)
  ]
);

// Demo sales leads ("I run a restaurant" opt-ins). Kept separate from demo customers and never purged.
export const demoLead = pgTable(
  'demo_lead',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    name: text('name').notNull(),
    email: text('email').notNull(),
    // E.164, nullable for rows predating collection; a conflict never backfills.
    phone: text('phone'),
    createdAt: ts('created_at').defaultNow().notNull(),
    // Set once the notification email to CustomersFly succeeds.
    notifiedAt: ts('notified_at')
  },
  (table) => [
    // One lead per email, so concurrent submits cannot duplicate the row or its notification.
    uniqueIndex('demo_lead_email_uq').on(table.email)
  ]
);

/**
 * Every message sent to a guest on either channel, successes and failures alike. Operational
 * mail (invites, sign-in codes, lead alerts, the resubscribe confirmation) is deliberately
 * absent, which is what lets restaurant, customer and campaign all be NOT NULL.
 */
export const message = pgTable(
  'message',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    customerId: text('customer_id')
      .notNull()
      .references(() => customer.id, { onDelete: 'cascade' }),
    // Null for an announcement broadcast.
    offerId: text('offer_id').references(() => offer.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    // The fan-out execution that sent this; null for the welcome send and the scheduled stages.
    // Writing it is the claim (`message_broadcast_claim_uq`).
    runId: text('run_id'),
    // 'email' | 'sms'
    channel: text('channel').notNull(),
    // 'initial' | 'reminder' | 'review-request' | 'referral-invite': the stage, not the campaign
    // type. A welcome offer can see all four; the invite is claimed under the referral campaign.
    kind: text('kind').notNull(),
    // Address or E.164 number exactly as sent.
    recipient: text('recipient').notNull(),
    // 'sent' | 'failed' | 'skipped', or 'pending' while a claimed send is in flight.
    status: text('status').notNull(),
    error: text('error'),
    // A retry bumps this on the same row; a genuine re-send is a new row.
    attempts: integer('attempts').notNull().default(1),
    sentAt: ts('sent_at'),
    // Resend email id or Twilio SID; what delivery webhooks correlate on.
    providerId: text('provider_id'),
    deliveredAt: ts('delivered_at'),
    clickedAt: ts('clicked_at'),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    // One scheduled send per stage per offer per channel; the row is written before the provider
    // call, so winning the insert is the right to send. The welcome is exempt because a guest who
    // re-submits really was mailed twice.
    uniqueIndex('message_scheduled_send_uq')
      .on(table.offerId, table.kind, table.channel)
      .where(sql`kind <> 'initial'`),
    // Still needed: the partial index above cannot serve a kind = 'initial' lookup.
    index('message_offer_kind_idx').on(table.offerId, table.kind),
    index('message_restaurant_created_idx').on(table.restaurantId, table.createdAt),
    // The admin retry worklist and the failure count beside the link to it.
    index('message_failed_idx')
      .on(table.restaurantId, table.createdAt)
      .where(sql`status = 'failed'`),
    // The Resend webhook's only lookup key.
    index('message_provider_idx').on(table.providerId),
    // The broadcast claim: one send per recipient per run. The predicate is for size, not
    // correctness (nulls are already distinct in a btree); do not "simplify" it away.
    uniqueIndex('message_broadcast_claim_uq')
      .on(table.runId, table.customerId, table.channel)
      .where(sql`run_id is not null`),
    // The stale-claim sweep, every minute. Holds only in-flight claims, so it stays near-empty.
    index('message_stale_claim_idx')
      .on(table.createdAt)
      .where(sql`status = 'pending'`),
    // A broadcast row can never cite a run belonging to a different campaign. MATCH SIMPLE
    // leaves this inert while `run_id` is null.
    foreignKey({
      columns: [table.runId, table.campaignId],
      foreignColumns: [campaignRun.id, campaignRun.campaignId],
      name: 'message_run_campaign_fk'
    }).onDelete('restrict')
  ]
);

/** Google review totals, one reading per refresh. The first entry is the baseline. */
export const reviewCountEntry = pgTable(
  'review_count_entry',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    count: integer('count').notNull(),
    rating: real('rating'),
    // 'manual' | 'places'
    source: text('source').notNull(),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [index('review_count_restaurant_created_idx').on(table.restaurantId, table.createdAt)]
);

// Fixed-window rate limiting; key is namespaced, e.g. "send:demo:ip:1.2.3.4"
export const rateLimit = pgTable('rate_limit', {
  key: text('key').primaryKey(),
  windowStart: ts('window_start').notNull(),
  count: integer('count').notNull()
});

/**
 * One row per scheduled job, proving it is alive. A missing row means "never ran" and never
 * alerts; only a job that has succeeded once can raise the alarm.
 */
export const jobRun = pgTable('job_run', {
  // 'sequence' | 'birthdays' | 'broadcast-drain'; see JOBS in jobs.ts.
  job: text('job').primaryKey(),
  lastSuccessAt: ts('last_success_at').notNull(),
  // Non-null while an outage alert is open; the value is when the last one went out.
  alertedAt: ts('alerted_at'),
  // Written on the down-to-up edge with the pre-outage lastSuccessAt, so the recovery mail can
  // say how long the job was gone.
  recoveredFrom: ts('recovered_from')
});

/**
 * Which restaurants an account can reach. Hand-written here rather than in `auth.schema.ts`
 * because that file is regenerated and Better Auth would drop the foreign keys.
 */
export const restaurantMember = pgTable(
  'restaurant_member',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    uniqueIndex('restaurant_member_user_restaurant_uq').on(table.userId, table.restaurantId),
    index('restaurant_member_restaurant_idx').on(table.restaurantId)
  ]
);

export * from './auth.schema.ts';
