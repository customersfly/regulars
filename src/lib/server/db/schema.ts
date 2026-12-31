import { sql, type SQL } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { REDEMPTION_MODES, type Redemption } from '../../redemption.ts';
import { user } from './auth.schema.ts';

/**
 * Every table the product uses. Unique indexes are the concurrency locks: a claim is winning
 * an insert against one, so read an index's comment before changing it. Fixed-value text
 * columns are typed with the unions below and fenced by a CHECK.
 */

export type CampaignType = 'welcome' | 'birthday' | 'referral' | 'broadcast';
/** Automations are 'active' or 'draft'; a broadcast moves draft, scheduled, sending, sent. */
export type CampaignStatus = 'draft' | 'active' | 'scheduled' | 'sending' | 'sent' | 'cancelled';
const CHANNELS = ['email', 'sms', 'both'] as const;
export type Channels = (typeof CHANNELS)[number];
export type Channel = 'email' | 'sms';
export type RunStatus = 'running' | 'done' | 'cancelled';
const MESSAGE_KINDS = [
  'welcome',
  'reminder',
  'review-request',
  'referral-invite',
  'referral-reward',
  'birthday',
  'broadcast',
] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
/** 'pending' is a claim whose provider call has not settled yet. */
export type MessageStatus = 'pending' | 'sent' | 'failed' | 'skipped';

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
// timestamptz, so instants round-trip whatever the process's zone.
const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts('created_at').defaultNow().notNull();
const oneOf = (column: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${column} in (${sql.join(
    values.map((value) => sql.raw(`'${value}'`)),
    sql`, `,
  )})`;

export const restaurant = pgTable(
  'restaurant',
  {
    id: id(),
    name: text('name').notNull(),
    // Printed on the QR codes, so never changed once set.
    slug: text('slug').notNull(),
    // IANA zone; every date the restaurant sees is rendered in it.
    timezone: text('timezone').notNull().default('UTC'),
    // R2 keys. A null logo falls back to a monogram.
    logoKey: text('logo_key'),
    qrPdfKey: text('qr_pdf_key'),
    qrPdfUploadedAt: ts('qr_pdf_uploaded_at'),
    googleReviewUrl: text('google_review_url'),
    googlePlaceId: text('google_place_id'),
    // Where the online door lands unless a gift carries its own link.
    orderingUrl: text('ordering_url'),
    // E.164. Set, it adds a "Call to order" door beside the online one.
    orderingPhone: text('ordering_phone'),
    redemption: text('redemption').$type<Redemption>().notNull().default('online'),
    // Reply-To on guest email; the sending address is send-only.
    contactEmail: text('contact_email'),
    // A key into GUEST_ACCENTS (`#lib/guest-accent`); null is the house amber.
    accent: text('accent'),
    // Postal address in the guest email footer; null falls back to `brand.postalAddress`.
    address: text('address'),
    // Set, every automated send is suppressed; the signup page stays live.
    pausedAt: ts('paused_at'),
    // Demo restaurants are left out of every report and get no follow-ups.
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('restaurant_slug_uq').on(t.slug),
    check('restaurant_redemption_valid', oneOf(t.redemption, REDEMPTION_MODES)),
  ],
);

/** Which restaurants an owner account reaches. Admins (`user.role = 'admin'`) reach all. */
export const restaurantMember = pgTable(
  'restaurant_member',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('restaurant_member_user_restaurant_uq').on(t.userId, t.restaurantId),
    index('restaurant_member_restaurant_idx').on(t.restaurantId),
  ],
);

/** A place outside the restaurant where its signup code hangs, told apart by `?via={key}`. */
export const partner = pgTable(
  'partner',
  {
    id: id(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // Printed, so never changed once created.
    key: text('key').notNull(),
    qrPdfKey: text('qr_pdf_key'),
    qrPdfUploadedAt: ts('qr_pdf_uploaded_at'),
    // Retired, never deleted: a retired code still credits its partner.
    retiredAt: ts('retired_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('partner_restaurant_key_uq').on(t.restaurantId, t.key)],
);

export const customer = pgTable(
  'customer',
  {
    id: id(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    // Full name as typed; greetings use the first word.
    name: text('name').notNull(),
    // Lowercased before every insert and lookup.
    email: text('email').notNull(),
    // E.164.
    phone: text('phone').notNull(),
    birthdayMonth: integer('birthday_month'),
    birthdayDay: integer('birthday_day'),
    // The most recent opt-in per channel; joining requires email consent.
    emailConsentAt: ts('email_consent_at').notNull(),
    // Every automated email filters on this. Only the tokenised /resubscribe link clears it.
    emailOptedOutAt: ts('email_opted_out_at'),
    // Null means the guest never ticked the SMS box.
    smsConsentAt: ts('sms_consent_at'),
    // A cache of Twilio's block list (error 21610); Twilio enforces the block itself.
    smsOptedOutAt: ts('sms_opted_out_at'),
    // Authenticates /unsubscribe and /resubscribe.
    unsubscribeToken: text('unsubscribe_token').notNull(),
    // The public half of the guest's referral link (`/r/{code}`), never a credential.
    referralCode: text('referral_code')
      .notNull()
      .default(sql`left(replace(gen_random_uuid()::text, '-', ''), 12)`),
    // Attribution, written on insert only. A referral beats a partner code, so at most one is set.
    partnerId: text('partner_id').references(() => partner.id, { onDelete: 'set null' }),
    referredByCustomerId: text('referred_by_customer_id').references(
      (): AnyPgColumn => customer.id,
      { onDelete: 'set null' },
    ),
    createdAt: createdAt(),
  },
  (t) => [
    // One guest per address and per number in a restaurant: signup matches on these, and a
    // unique violation from a double submit lands here.
    uniqueIndex('customer_restaurant_email_uq').on(t.restaurantId, t.email),
    uniqueIndex('customer_restaurant_phone_uq').on(t.restaurantId, t.phone),
    uniqueIndex('customer_unsubscribe_token_uq').on(t.unsubscribeToken),
    uniqueIndex('customer_referral_code_uq').on(t.referralCode),
    index('customer_restaurant_created_idx').on(t.restaurantId, t.createdAt),
    index('customer_partner_idx')
      .on(t.partnerId)
      .where(sql`partner_id is not null`),
    index('customer_referred_by_idx')
      .on(t.referredByCustomerId)
      .where(sql`referred_by_customer_id is not null`),
    index('customer_birthday_idx')
      .on(t.restaurantId, t.birthdayMonth, t.birthdayDay)
      .where(sql`birthday_month is not null`),
    // Both null, or a real calendar date (Feb 29 allowed). The leading equality rejects a
    // half-filled pair: a CHECK only fails on an explicit false.
    check(
      'customer_birthday_valid',
      sql`(${t.birthdayMonth} is null) = (${t.birthdayDay} is null) and (${t.birthdayMonth} is null or (${t.birthdayMonth} between 1 and 12 and ${t.birthdayDay} between 1 and case ${t.birthdayMonth} when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end))`,
    ),
  ],
);

/**
 * Reusable gift text. An automation owns an ordered set through `campaignId`; a library
 * template has none and is attached to a broadcast by `campaign.templateId`.
 */
export const offerTemplate = pgTable(
  'offer_template',
  {
    id: id(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id').references((): AnyPgColumn => campaign.id, {
      onDelete: 'cascade',
    }),
    // Order within the set. Not unique: a swap would refuse its intermediate state.
    position: integer('position').notNull().default(0),
    // Retired, never deleted: issued gifts point here.
    retiredAt: ts('retired_at'),
    // Owner-facing label, never shown to guests.
    name: text('name').notNull(),
    description: text('description').notNull(),
    // The code the till honours: A-Z, 0-9 and dashes, at most 16 (it spends SMS characters).
    promoCode: text('promo_code'),
    // This gift's own online destination; null falls back to `restaurant.orderingUrl`.
    orderingUrl: text('ordering_url'),
    createdAt: createdAt(),
  },
  (t) => [
    index('offer_template_restaurant_idx').on(t.restaurantId),
    index('offer_template_campaign_idx').on(t.campaignId, t.position),
  ],
);

/** Every offer comes from a campaign; each restaurant owns one permanent 'welcome' campaign. */
export const campaign = pgTable(
  'campaign',
  {
    id: id(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    type: text('type').$type<CampaignType>().notNull(),
    name: text('name').notNull(),
    // A broadcast's attached gift (null is an announcement). Automations own their gifts
    // through `offer_template.campaign_id` instead.
    templateId: text('template_id').references(() => offerTemplate.id, {
      onDelete: 'restrict',
    }),
    channels: text('channels').$type<Channels>().notNull().default('email'),
    // The welcome's follow-up stages have their own switches: turning the welcome text on
    // must not turn on a reminder text days later.
    reminderChannels: text('reminder_channels').$type<Channels>().notNull().default('email'),
    reviewChannels: text('review_channels').$type<Channels>().notNull().default('both'),
    // Composed broadcasts only. The SMS body is written separately: one segment is a sentence.
    subject: text('subject'),
    body: text('body'),
    smsBody: text('sms_body'),
    status: text('status').$type<CampaignStatus>().notNull().default('draft'),
    // Referral programme only: rewards one guest may earn. Null reads as the default.
    rewardCap: integer('reward_cap'),
    scheduledFor: ts('scheduled_for'),
    sentAt: ts('sent_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('campaign_restaurant_idx').on(t.restaurantId),
    // At most one of each automation per restaurant, which makes the offer index below mean
    // "one welcome offer per guest".
    uniqueIndex('campaign_welcome_uq')
      .on(t.restaurantId)
      .where(sql`type = 'welcome'`),
    uniqueIndex('campaign_birthday_uq')
      .on(t.restaurantId)
      .where(sql`type = 'birthday'`),
    uniqueIndex('campaign_referral_uq')
      .on(t.restaurantId)
      .where(sql`type = 'referral'`),
    // The hourly job's scan for due scheduled broadcasts.
    index('campaign_due_idx').on(t.status, t.scheduledFor),
    check('campaign_type_valid', oneOf(t.type, ['welcome', 'birthday', 'referral', 'broadcast'])),
    check(
      'campaign_status_valid',
      sql`case when ${t.type} = 'broadcast' then ${oneOf(t.status, ['draft', 'scheduled', 'sending', 'sent', 'cancelled'])} else ${oneOf(t.status, ['draft', 'active'])} end`,
    ),
    check('campaign_channels_valid', oneOf(t.channels, CHANNELS)),
    check('campaign_reminder_channels_valid', oneOf(t.reminderChannels, CHANNELS)),
    check('campaign_review_channels_valid', oneOf(t.reviewChannels, CHANNELS)),
    check(
      'campaign_template_broadcast_only',
      sql`${t.type} = 'broadcast' or ${t.templateId} is null`,
    ),
    check(
      'campaign_reward_cap_valid',
      sql`${t.rewardCap} is null or ${t.rewardCap} between 1 and 50`,
    ),
  ],
);

/**
 * One execution of a broadcast or of a day's birthdays. `message.runId` is what tells "this run
 * already reached Alice" from "Alice has been reached before".
 */
export const campaignRun = pgTable(
  'campaign_run',
  {
    id: id(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    status: text('status').$type<RunStatus>().notNull().default('running'),
    // The audience is frozen at `startedAt`; this is its size then.
    plannedRecipients: integer('planned_recipients').notNull().default(0),
    // A daily automation's restaurant-local date; null for a broadcast.
    localDate: date('local_date'),
    startedAt: ts('started_at').defaultNow().notNull(),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    // At most one live run per campaign, so two concurrent starts make one run.
    uniqueIndex('campaign_run_live_uq')
      .on(t.campaignId)
      .where(sql`status = 'running'`),
    // One birthday run per restaurant-local day, even after that day's run is done.
    uniqueIndex('campaign_run_day_uq')
      .on(t.campaignId, t.localDate)
      .where(sql`local_date is not null`),
    // Target of the composite foreign keys on `offer` and `message`.
    unique('campaign_run_id_campaign_uq').on(t.id, t.campaignId),
    check('campaign_run_status_valid', oneOf(t.status, ['running', 'done', 'cancelled'])),
  ],
);

/**
 * A referral reward: the referrer is owed a gift because `friend` used their welcome gift.
 * Inserting this row is the claim, in the same transaction as the reward's offer.
 */
export const referralReward = pgTable(
  'referral_reward',
  {
    id: id(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    referrerId: text('referrer_id')
      .notNull()
      .references(() => customer.id, { onDelete: 'cascade' }),
    friendId: text('friend_id')
      .notNull()
      .references(() => customer.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    // One reward per friend, ever.
    uniqueIndex('referral_reward_friend_uq').on(t.friendId),
    // Counting a referrer's rewards against the cap.
    index('referral_reward_referrer_idx').on(t.referrerId),
  ],
);

export const offer = pgTable(
  'offer',
  {
    id: id(),
    // Unguessable: the /go/{token} link and the guest's only credential.
    token: text('token').notNull(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    customerId: text('customer_id')
      .notNull()
      .references(() => customer.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    // The broadcast or birthday run that issued it; null for the welcome and rewards.
    runId: text('run_id'),
    // The referral reward this offer pays; null otherwise.
    rewardId: text('reward_id').references(() => referralReward.id, { onDelete: 'cascade' }),
    // Door stamps, each first-write-only, each written in one UPDATE with `chosenItemId`.
    // A call also writes `clickedAt`: a call is a click.
    clickedAt: ts('clicked_at'),
    calledAt: ts('called_at'),
    redeemedAt: ts('redeemed_at'),
    // The gift picked, non-null exactly when a door was used. It never changes once set.
    chosenItemId: text('chosen_item_id').references((): AnyPgColumn => offerItem.id),
    issuedAt: ts('issued_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('offer_token_uq').on(t.token),
    // One offer per guest per send, forever: the welcome once, each run once, each reward
    // once. Issuing inserts `on conflict do nothing` against it and adopts the winner.
    uniqueIndex('offer_customer_send_uq').on(
      t.customerId,
      sql`coalesce(${t.runId}, ${t.rewardId}, ${t.campaignId})`,
    ),
    index('offer_customer_idx').on(t.customerId),
    index('offer_restaurant_issued_idx').on(t.restaurantId, t.issuedAt),
    // The hourly follow-up scans, each partial on the state its query requires.
    index('offer_unclicked_issued_idx')
      .on(t.issuedAt)
      .where(sql`clicked_at is null`),
    index('offer_engaged_idx')
      .on(sql`least(${t.clickedAt}, ${t.redeemedAt})`)
      .where(sql`clicked_at is not null or redeemed_at is not null`),
    index('offer_chosen_item_idx')
      .on(t.chosenItemId)
      .where(sql`chosen_item_id is not null`),
    // An offer can never cite another campaign's run. Inert while `run_id` is null.
    foreignKey({
      columns: [t.runId, t.campaignId],
      foreignColumns: [campaignRun.id, campaignRun.campaignId],
      name: 'offer_run_campaign_fk',
    }).onDelete('restrict'),
  ],
);

/**
 * One gift inside an offer; the guest picks one. Snapshots of the template at issue time, so the
 * guest gets what they were promised after the template changes.
 */
export const offerItem = pgTable(
  'offer_item',
  {
    id: id(),
    offerId: text('offer_id')
      .notNull()
      .references(() => offer.id, { onDelete: 'cascade' }),
    // RESTRICT is what makes "retire, never delete" the only way to withdraw a template.
    templateId: text('template_id')
      .notNull()
      .references(() => offerTemplate.id, { onDelete: 'restrict' }),
    // The template's position at issue, so the guest's page keeps its order.
    position: integer('position').notNull().default(0),
    description: text('description').notNull(),
    promoCode: text('promo_code'),
    // Null means the restaurant's ordering page, read live.
    orderingUrl: text('ordering_url'),
  },
  (t) => [
    // One gift per template per offer, which makes topping an offer up idempotent.
    uniqueIndex('offer_item_offer_template_uq').on(t.offerId, t.templateId),
    index('offer_item_template_idx').on(t.templateId),
  ],
);

/**
 * Every message sent to a guest, on either channel, whatever became of it. Operational mail
 * (sign-in codes, lead alerts, resubscribe confirmations) is not recorded here.
 */
export const message = pgTable(
  'message',
  {
    id: id(),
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
    // The run that sent it; writing it is the run's claim on this guest.
    runId: text('run_id'),
    channel: text('channel').$type<Channel>().notNull(),
    kind: text('kind').$type<MessageKind>().notNull(),
    // Address or E.164 number exactly as sent.
    recipient: text('recipient').notNull(),
    status: text('status').$type<MessageStatus>().notNull(),
    error: text('error'),
    sentAt: ts('sent_at'),
    // Resend email id or Twilio SID; what the webhook correlates on.
    providerId: text('provider_id'),
    createdAt: createdAt(),
  },
  (t) => [
    // The claim for everything but the welcome: one send per offer per kind per channel,
    // written as 'pending' before the provider call. A row in any status blocks a second.
    // The welcome is exempt because a guest who signs up again really is mailed again.
    uniqueIndex('message_offer_claim_uq')
      .on(t.offerId, t.kind, t.channel)
      .where(sql`kind <> 'welcome'`),
    // A run's claim: one send per guest per channel per run.
    uniqueIndex('message_run_claim_uq')
      .on(t.runId, t.customerId, t.channel)
      .where(sql`run_id is not null`),
    index('message_offer_kind_idx').on(t.offerId, t.kind),
    index('message_restaurant_created_idx').on(t.restaurantId, t.createdAt),
    // A guest's recent texts, counted before each one more (`TEXT_LIMIT`).
    index('message_customer_text_idx')
      .on(t.customerId, t.createdAt)
      .where(sql`channel = 'sms'`),
    // The failed-sends list.
    index('message_failed_idx')
      .on(t.restaurantId, t.createdAt)
      .where(sql`status = 'failed'`),
    // The stale-claim sweep; holds only in-flight claims, so it stays near empty.
    index('message_pending_idx')
      .on(t.createdAt)
      .where(sql`status = 'pending'`),
    index('message_provider_idx')
      .on(t.providerId)
      .where(sql`provider_id is not null`),
    foreignKey({
      columns: [t.runId, t.campaignId],
      foreignColumns: [campaignRun.id, campaignRun.campaignId],
      name: 'message_run_campaign_fk',
    }).onDelete('restrict'),
    check('message_channel_valid', oneOf(t.channel, ['email', 'sms'])),
    check('message_status_valid', oneOf(t.status, ['pending', 'sent', 'failed', 'skipped'])),
    check('message_kind_valid', oneOf(t.kind, MESSAGE_KINDS)),
  ],
);

/** Google review totals, one reading per refresh. The first reading is the baseline. */
export const reviewCountEntry = pgTable(
  'review_count_entry',
  {
    id: id(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    count: integer('count').notNull(),
    rating: real('rating'),
    createdAt: createdAt(),
  },
  (t) => [index('review_count_restaurant_created_idx').on(t.restaurantId, t.createdAt)],
);

/** Details left under "Run a restaurant?" in the demo. Never purged with the demo's guests. */
export const demoLead = pgTable(
  'demo_lead',
  {
    id: id(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    createdAt: createdAt(),
    // Set once the alert to LEAD_NOTIFY_EMAIL went out.
    notifiedAt: ts('notified_at'),
  },
  // One lead per address, so concurrent submits cannot duplicate the row or its alert.
  (t) => [uniqueIndex('demo_lead_email_uq').on(t.email)],
);

/** Fixed-window counters (`rate-limit.ts`); the key is namespaced, e.g. `signin:ip:1.2.3.4`. */
export const rateLimit = pgTable('rate_limit', {
  key: text('key').primaryKey(),
  windowStart: ts('window_start').notNull(),
  count: integer('count').notNull(),
});

/** When each scheduled job last ran, shown on /admin. */
export const jobRun = pgTable('job_run', {
  job: text('job').primaryKey(),
  lastStartedAt: ts('last_started_at'),
  // Set when the last run ended, well or not; null while it is still running.
  lastFinishedAt: ts('last_finished_at'),
  lastSucceededAt: ts('last_succeeded_at'),
  // The last failure's message, cleared by the next success.
  lastError: text('last_error'),
  // What the last run counted (sent, failed, swept...), as the job reported it.
  lastCounts: jsonb('last_counts').$type<Record<string, number>>(),
});

export * from './auth.schema.ts';

export type Restaurant = typeof restaurant.$inferSelect;
export type Customer = typeof customer.$inferSelect;
export type Campaign = typeof campaign.$inferSelect;
export type Offer = typeof offer.$inferSelect;
export type Message = typeof message.$inferSelect;
