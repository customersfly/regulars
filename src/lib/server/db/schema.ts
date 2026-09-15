import { sql } from 'drizzle-orm';
import { user } from './auth.schema';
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

// Store instants as timestamptz so they round-trip exactly regardless of the
// process's local zone. Plain `timestamp` (without tz) is parsed in local time
// on read, which shifts every stored moment — a signup, a click, a send — by
// the server's offset.
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const restaurant = pgTable(
  'restaurant',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    name: text('name').notNull(),
    // Immutable once set — it is printed on the table QR codes. Reserved values
    // live in RESERVED_SLUGS (src/lib/server/validation.ts), the single list.
    slug: text('slug').notNull().unique(),
    // The welcome offer's text lives on its offer_template, reached through this
    // restaurant's `welcome` campaign — see offerTemplate/campaign below.
    // IANA timezone; every date this restaurant sees is rendered in it, and the
    // birthday automation fires by its local clock.
    timezone: text('timezone').notNull().default('UTC'),
    // R2 object key for the uploaded logo, served from /logos/<key>. Null falls
    // back to a generic icon on the guest-facing pages.
    logoKey: text('logo_key'),
    // R2 object key for the printable QR PDF an admin uploaded — designed
    // outside the app (no PDF library runs on workerd) and served only through
    // the admin QR page. Null means none has been made yet.
    qrPdfKey: text('qr_pdf_key'),
    // When the current PDF was uploaded, so an admin replacing it can tell a
    // stale file from a fresh one.
    qrPdfUploadedAt: ts('qr_pdf_uploaded_at'),
    // Where review requests send the guest. Built from googlePlaceId at
    // provisioning time, but editable — a restaurant may prefer its own link.
    googleReviewUrl: text('google_review_url'),
    // The restaurant's own online-ordering site — where the "Order online" door
    // of every guest offer link lands, via the tracked /go/{token} route.
    // Absolute http(s), validated at the form. Nullable in the schema, but
    // required on the form and a setup gap when missing *whenever `redemption`
    // includes online*: a restaurant without it has nowhere to send guests, and
    // /go answers 404 for an online-only one. An in-store-only restaurant has no
    // use for it and may leave it empty.
    orderingUrl: text('ordering_url'),
    // How a guest uses their offer: 'online' (the link 302s straight to
    // orderingUrl, as it always has), 'in-store' (the link opens the hosted
    // offer page with a "Redeem in store" door alone) or 'both' (the page with
    // both doors). Admin-set at provisioning; owners see it read-only, because it
    // changes what every link in every inbox does and which tiles the dashboard
    // draws. The CHECK below is the value list; `$lib/redemption` is its type.
    redemption: text('redemption').notNull().default('online'),
    // Reply-To on guest-facing email, so a guest who replies reaches the
    // restaurant rather than the send-only sending address.
    contactEmail: text('contact_email'),
    // The ink a restaurant's guest pages are printed in: its name on the ticket,
    // its monogram, its gift lines. A key into `GUEST_ACCENTS` in
    // `$lib/guest-accent`, never a free colour — every ink there is measured to
    // hold AA as small text on the guest cream. Null is the house amber. Owner-set
    // on Settings; the paper itself stays cream for every restaurant.
    accent: text('accent'),
    // Google Places (New) place ID, captured when the admin picks the restaurant
    // from search. Kept so review counts can later be refreshed from the Places
    // API instead of typed in by hand.
    googlePlaceId: text('google_place_id'),
    // Postal address in the footer of every guest-facing email — CAN-SPAM wants
    // the advertiser's, and for a restaurant's offer that is the restaurant. The
    // Places picker fills it in, but it is plain editable text and stored rather
    // than resolved at send time: the sends run in the cron Worker, where a
    // Places outage would mean no footer at all. Null falls back to
    // COMPANY_ADDRESS, which is right for the demo restaurant — its mail is
    // really CustomersFly's own marketing.
    address: text('address'),
    // When set, every automated send for this restaurant is suppressed — the
    // signup page stays live and keeps recording customers, offers and consent.
    pausedAt: ts('paused_at'),
    // Every reporting/export/metrics query must exclude isDemo restaurants
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    check('restaurant_redemption_valid', sql`${table.redemption} in ('online', 'in-store', 'both')`)
  ]
);

export const customer = pgTable(
  'customer',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    // The guest's full name, as typed at signup. Greetings take the first word
    // of it through `$lib/guest-name`; lists and exports show the whole thing.
    name: text('name').notNull(),
    // Always lowercased before insert/lookup
    email: text('email').notNull(),
    // Required at signup and validated to E.164 before insert. Stored in E.164
    // since migration 0031, so the unique index below can see two spellings
    // of one number as one; rows written before it may still hold the raw
    // text (nothing can normalise them in SQL), and normalisation happens
    // again at send time regardless.
    phone: text('phone').notNull(),
    birthdayMonth: integer('birthday_month'),
    birthdayDay: integer('birthday_day'),
    // Consent and opt-out are paired per channel: <channel>ConsentAt records
    // the opt-in, <channel>OptedOutAt the revocation. "Opted out" rather than
    // "unsubscribed" because it has to cover both an unsubscribe click and a
    // STOP reply, and neither channel's word fits the other.
    //
    // Both hold the *most recent* opt-in, but what moves them is no longer one
    // rule, and the split is the point:
    //
    // - A *subscribed* guest re-submitting the signup form moves both, since
    //   one tick covers both channels.
    // - An *opted-out* guest re-submitting moves neither. That form cannot
    //   re-subscribe anyone (decisions.md §19), and recording consent we would
    //   then refuse to act on would put a lie in the column that has to answer
    //   for it.
    // - Confirming through /resubscribe moves emailConsentAt alone: that click
    //   speaks for the channel it arrived on, and nothing about texts.
    //
    // The first moment is not lost in any of those: consent is required to join
    // and one tick covers both channels, so createdAt below IS the first
    // consent, for both of them.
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
    // Stable per-customer token, named for the email convention and the
    // /unsubscribe link it was minted for. It authenticates /resubscribe too —
    // the same secret for the inverse operation, because arriving at either
    // address proves the one thing that matters: whoever clicked reads this
    // inbox. Both pages cover email alone; texts are governed by STOP.
    unsubscribeToken: text('unsubscribe_token').notNull().unique(),
    // Signup moment, and therefore the first consent on both channels — the row
    // only exists because someone ticked the required box. The consent columns
    // above move on re-subscribe; this one never does.
    createdAt: ts('created_at').defaultNow().notNull(),
    updatedAt: ts('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    /**
     * The partner code this guest scanned to join, and null for a guest who
     * joined any other way — the restaurant's own tables, a link, the demo.
     *
     * Written **once**, when the row is inserted, and never after: a guest
     * already on the list who scans a partner's code is not that partner's
     * guest, so a re-submit through `?via=` leaves it alone (decisions.md §53).
     * SET NULL, so removing a partner by hand reads its guests as direct rather
     * than deleting them. Typed through `AnyPgColumn` because `partner` is
     * declared below.
     */
    partnerId: text('partner_id').references((): AnyPgColumn => partner.id, {
      onDelete: 'set null'
    })
  },
  (table) => [
    uniqueIndex('customer_restaurant_email_uq').on(table.restaurantId, table.email),
    // The per-source counts group a restaurant's guests by partner. Partial,
    // because most guests join at the restaurant's own tables and there is
    // nothing to find among the nulls.
    index('customer_partner_idx')
      .on(table.partnerId)
      .where(sql`partner_id is not null`),
    // One guest per number per restaurant, the second half of "one welcome
    // offer per person": the email index alone let anyone rejoin on a fresh
    // address with the same phone. The signup flow looks a guest up by email
    // and then by phone, and its 23505 handler matches both names — keep the
    // `customer_restaurant_` prefix when touching either.
    uniqueIndex('customer_restaurant_phone_uq').on(table.restaurantId, table.phone),
    // Supersedes a bare (restaurant_id) index, which it contains as its
    // leftmost prefix. The trailing column serves a broadcast's audience scan
    // — restaurant's guests, frozen at the run's start, in signup order — and
    // the dashboard's "signups this week" filter.
    index('customer_restaurant_created_idx').on(table.restaurantId, table.createdAt),
    index('customer_createdAt_idx').on(table.createdAt),
    // The birthday automation's daily lookup: this restaurant's guests whose
    // month and day are today. Partial because a birthday is optional and most
    // rows have none — there is no reason to index the nulls the query will
    // never ask for.
    index('customer_birthday_idx')
      .on(table.restaurantId, table.birthdayMonth, table.birthdayDay)
      .where(sql`birthday_month is not null`),
    // Birthday is month + day only (no year). Both null, or a real calendar
    // date — Feb 29 allowed since there is no year. Backstops app validation.
    //
    // The leading equality is what makes a half-filled pair fail. Without it,
    // `(both null) OR (both in range)` evaluates to NULL for month-without-day
    // — and a CHECK rejects only on explicit FALSE, so half a birthday slipped
    // through. `false AND NULL` is FALSE, which is why the equality has to
    // come first rather than being one more OR arm.
    check(
      'customer_birthday_valid',
      sql`(${table.birthdayMonth} is null) = (${table.birthdayDay} is null) and (${table.birthdayMonth} is null or (${table.birthdayMonth} between 1 and 12 and ${table.birthdayDay} between 1 and case ${table.birthdayMonth} when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end))`
    )
  ]
);

/**
 * A partner code: one place outside the restaurant where its signup QR hangs —
 * a barber's window, a gym's front desk — told apart by a key on the one signup
 * URL, `/{slug}/vip?via={key}` (decisions.md §53).
 *
 * A source, not a campaign. A guest who scans one gets the same page and the
 * same welcome offers as one who scanned a table card, and the only trace it
 * leaves is `customer.partner_id`. Nothing about sending knows it exists.
 */
export const partner = pgTable(
  'partner',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    // Who the partner is, as an admin and the owner read it. Never shown to guests.
    name: text('name').notNull(),
    /**
     * The `via` value on the code: lowercase and slug-shaped
     * (`partnerKeyProblem`). **Immutable once created**, for the reason
     * `restaurant.slug` is — it is printed, and changing it would strand every
     * code already in a window. Nothing writes it after the insert.
     */
    key: text('key').notNull(),
    // This partner's printable card, exactly as `restaurant.qrPdfKey` is the
    // restaurant's own: uploaded by an admin, designed outside the app (§41).
    qrPdfKey: text('qr_pdf_key'),
    qrPdfUploadedAt: ts('qr_pdf_uploaded_at'),
    // Retired, never deleted. A retired code still credits its partner — the
    // sign may still be up — and simply leaves the owner's Campaigns page.
    retiredAt: ts('retired_at'),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    // One key per restaurant: a scan is resolved by key, and two rows on one
    // key would credit whichever the lookup happened to find first.
    uniqueIndex('partner_restaurant_key_uq').on(table.restaurantId, table.key)
  ]
);

/**
 * Reusable offer text. A restaurant's automations own an *ordered set* of
 * these through `campaignId`; a library template owns none and is attached to
 * a one-time campaign by `campaign.templateId` instead.
 *
 * The welcome campaign is the one that really carries several: a guest's
 * welcome offer carries every active welcome template as an option, one
 * `offer_item` each, and the guest picks one (decisions.md §52). The birthday campaign owns exactly one,
 * enforced in code rather than by an index — nothing about the schema would
 * mind a second, and the day a birthday sends two this table is already right.
 */
export const offerTemplate = pgTable(
  'offer_template',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    /**
     * The automation that owns this template, and null for a library template.
     *
     * Which way this points is what lets an automation own *several*: the old
     * `campaign.templateId` could only ever name one. It also decides what the
     * offer library shows and what it may delete — a template with a campaign
     * is an automation's, and editing or deleting it through the library would
     * silently rewrite what the signup flow sends (`libraryTemplates` and
     * `deleteTemplate`). CASCADE because a campaign is only ever deleted with
     * its restaurant, and its templates go the same way.
     *
     * Typed through `AnyPgColumn` to break the reference cycle: `campaign`
     * still points back here for broadcasts, and it is declared below.
     */
    campaignId: text('campaign_id').references((): AnyPgColumn => campaign.id, {
      onDelete: 'cascade'
    }),
    /**
     * Where this offer sits in its campaign's set — the order the guest is
     * shown them in, and the order they are issued in.
     *
     * Deliberately **not** unique per campaign: a reorder swaps two rows'
     * positions, and a non-deferrable unique index would refuse the
     * intermediate state of any swap. `automationTemplates` orders by
     * `(position, created_at)` so ties are still resolved the same way twice.
     */
    position: integer('position').notNull().default(0),
    /**
     * When the owner retired this offer, and null while it is being issued.
     *
     * Retired, never deleted: `offer_item.template_id` is RESTRICT, so a
     * template a guest was issued cannot be removed — and should not be, since
     * the per-offer figures on the automation's page are its history. A
     * retired offer stops going out to new guests and keeps its numbers.
     */
    retiredAt: ts('retired_at'),
    // Admin-facing label ("Welcome offer"), not shown to guests.
    name: text('name').notNull(),
    // Guest-facing text, snapshotted into offer_item.description at issue time.
    description: text('description').notNull(),
    // Optional literal promo code the guest types at the restaurant's own
    // ordering site ("use code BOGOPIZZA") — the POS enforces it, we only print
    // it. Uppercase A–Z/0–9/dash, capped at 16 characters because it spends the
    // SMS septet budget. Null means the message carries the link alone.
    promoCode: text('promo_code'),
    // Where this offer's online door lands, when it is not the restaurant's
    // ordering page: an item page, or a link that pre-applies the discount on
    // a POS that supports one. Null falls back to `restaurant.orderingUrl`.
    // Per template rather than per restaurant because the destination is a
    // property of the *offer* — a welcome-item deep link set as the
    // restaurant's one URL sent every birthday and campaign offer to the
    // welcome item (decisions.md §51). Absolute http(s), validated at the form.
    orderingUrl: text('ordering_url'),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    index('offer_template_restaurant_idx').on(table.restaurantId),
    // One automation's set, in order — the read behind every issue, every
    // preview and the owner's own list.
    index('offer_template_campaign_idx').on(table.campaignId, table.position)
  ]
);

/**
 * Every offer comes from a campaign — including the welcome offer, whose
 * campaign is a permanent system row per restaurant (`type = 'welcome'`,
 * created alongside the restaurant and never listed or deleted as a broadcast).
 * That uniformity is why one partial unique index on offer covers welcome
 * offers, broadcasts, and future birthday/win-back sources alike.
 */
export const campaign = pgTable(
  'campaign',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    // 'welcome' (system automation) | 'broadcast' (composed send).
    // Later: 'birthday', 'winback' — new values, not new tables.
    type: text('type').notNull(),
    name: text('name').notNull(),
    /**
     * A **broadcast's** attached offer, and null on every automation row.
     *
     * For a broadcast, presence IS the distinction: null = announcement, set =
     * offer drop. RESTRICT so a template that has been sent can't be deleted
     * out from under its history.
     *
     * An automation's offers hang off `offer_template.campaign_id` instead,
     * pointing the other way, because an automation owns a *set* and one
     * column can only name one (decisions.md §52). The CHECK below is what
     * keeps that from being a convention: a hand-written automation row that
     * still fills this in fails loudly rather than being found by a query that
     * no longer joins on it.
     */
    templateId: text('template_id').references(() => offerTemplate.id, {
      onDelete: 'restrict'
    }),
    /**
     * 'email' | 'sms' | 'both'. **The one answer to "does this campaign
     * text?"** — the signup action reads it instead of `restaurant.isDemo`,
     * which is what it used while the demo was the only permitted sender.
     * Setting it to 'both' really does start texting.
     *
     * Per-recipient eligibility is still decided per channel on top of this:
     * email needs no opt-out, SMS needs consent and no opt-out (`canSms`). A
     * campaign on 'both' therefore reaches each guest on whichever channels
     * they are individually eligible for, which for a guest who never ticked
     * the box is email alone.
     */
    channels: text('channels').notNull().default('email'),
    /**
     * What the **reminder stage** sends on. Meaningful on welcome and birthday
     * rows — those are the campaigns whose offers get a reminder at all
     * (`STAGE_CAMPAIGN_TYPES` in sequence.ts); the stage hangs off the issuing
     * campaign (`offer.campaignId`) because `kind` is the stage, not the
     * campaign (decisions.md §6).
     *
     * Its own column rather than a reuse of `channels`, because the two
     * questions have different answers: the welcome text goes out the moment a
     * guest hands over their number and asks for it, while a reminder is an
     * unprompted second message days later. Turning the first on must not turn
     * the second on, and one column cannot say that.
     */
    reminderChannels: text('reminder_channels').notNull().default('email'),
    /**
     * What the **review-request stage** sends on. Meaningful on the welcome
     * row alone — the stage is welcome-only by the type filters in sequence.ts
     * — and separate from `reminderChannels` because the two defaults point in
     * opposite directions: the review request follows a redemption the guest
     * just made and defaults to texting, while the reminder is unprompted and
     * defaults to email alone. One column held both stages once, and could not
     * say "review texts on, reminder texts off" (decisions.md §30).
     */
    reviewChannels: text('review_channels').notNull().default('both'),
    // Composed broadcasts only; welcome content comes from code-built templates.
    subject: text('subject'),
    body: text('body'),
    // The text version, written separately rather than derived from `body`: one
    // GSM-7 segment has room for a sentence once the brand, code, link and STOP
    // notice are counted, and a truncated email body reads as broken rather than
    // brief. Null on an email-only broadcast and on every automation.
    smsBody: text('sms_body'),
    // 'active' for automations; see the CHECK below for a broadcast's states.
    status: text('status').notNull().default('draft'),
    scheduledFor: ts('scheduled_for'),
    sentAt: ts('sent_at'),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    index('campaign_restaurantId_idx').on(table.restaurantId),
    // Exactly one welcome campaign per restaurant. This is what makes "one live
    // welcome offer per customer" fall out of the offer index below.
    uniqueIndex('campaign_welcome_uq')
      .on(table.restaurantId)
      .where(sql`type = 'welcome'`),
    // The same for birthdays, and required rather than tidy: it is the arbiter
    // `ensureCampaign`'s ON CONFLICT infers, and without it two birthday
    // campaigns could exist for one restaurant — which would let one guest hold
    // two live birthday offers, since the offer index keys on the campaign.
    uniqueIndex('campaign_birthday_uq')
      .on(table.restaurantId)
      .where(sql`type = 'birthday'`),
    // Serves two scans the drain makes every minute: promoting a schedule
    // whose time has come, and finding a broadcast left `sending` with no live
    // run. Not partial, so one index does both.
    index('campaign_due_idx').on(table.status, table.scheduledFor),
    // Only constrains broadcasts, leaving an automation's 'active' alone.
    check(
      'campaign_broadcast_status_valid',
      sql`${table.type} <> 'broadcast' or ${table.status} in ('draft','scheduled','sending','sent','cancelled')`
    ),
    // An automation's offers are `offer_template.campaign_id`'s, so this column
    // is a broadcast's alone. Enforced rather than documented because the
    // failure it prevents is silent: a row that filled it in would simply not
    // be found by the reads that go the other way, and would read as a
    // restaurant with no offer set up.
    check(
      'campaign_template_broadcast_only',
      sql`${table.type} = 'broadcast' or ${table.templateId} is null`
    )
  ]
);

/**
 * One execution of a fan-out.
 *
 * This exists so a run can be *named*, which is the whole of the broadcast
 * claim: `message.runId` separates "this run already reached Alice" from "Alice
 * has been reached before". The campaign cannot serve that purpose — a
 * perpetual automation reuses one campaign row forever, so keying on it would
 * make a birthday campaign's second year collide with its first and go
 * silently unsent. See decisions.md, "A broadcast is a run, and the run names
 * the claim", which records two earlier attempts that failed exactly that way.
 */
export const campaignRun = pgTable(
  'campaign_run',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    // RESTRICT: a run is the history of a send and outlives nothing.
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    // 'running' | 'done' | 'cancelled'.
    status: text('status').notNull().default('running'),
    // The audience size measured when the run started. Progress is counted from
    // the ledger; this is the denominator, and it cannot drift because the
    // audience is frozen at `startedAt` (see the drain's batch query).
    plannedRecipients: integer('planned_recipients').notNull().default(0),
    // What this execution *is*, for an automation that runs on a cadence: the
    // birthday job sets the restaurant's local date, `2026-07-30`. Null for a
    // broadcast, which is a one-off and needs no name beyond its id.
    //
    // `campaign_run_live_uq` below is not enough on its own. It stops two runs
    // being live at once, but once a run is `done` nothing stops a second for
    // the same day — and both dedup mechanisms key on `run_id`, so a second run
    // is a different id, conflicts with nothing, and mails every guest twice.
    runKey: text('run_key'),
    startedAt: ts('started_at').defaultNow().notNull(),
    finishedAt: ts('finished_at')
  },
  (table) => [
    // At most one live run per campaign, which is also what makes `ensureRun`
    // idempotent under two concurrent cron ticks. It doubles as the index for
    // "which runs need draining?", so that query needs no index of its own.
    uniqueIndex('campaign_run_live_uq')
      .on(table.campaignId)
      .where(sql`status = 'running'`),
    // One run per campaign per key, live or finished. Partial for size, the
    // same reasoning as `message_broadcast_claim_uq`: nulls are already
    // distinct in a btree, so this only keeps every broadcast run out of it.
    uniqueIndex('campaign_run_key_uq')
      .on(table.campaignId, table.runKey)
      .where(sql`run_key is not null`),
    // Redundant against the primary key, and not here for uniqueness: it is the
    // target of message's composite foreign key below.
    unique('campaign_run_id_campaign_uq').on(table.id, table.campaignId)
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
    // What issued this offer. RESTRICT: a campaign that has issued offers keeps
    // its history — deleting it would orphan them from their origin.
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    /**
     * Which execution of a fan-out issued this, and null for the welcome offer,
     * which is issued one guest at a time rather than in a run.
     *
     * It exists to key the active-offer index below on the *send* rather than
     * the campaign — see that index for why that distinction decides whether a
     * yearly automation can ever work.
     */
    runId: text('run_id'),
    /**
     * First tap of the "Order online" door on this offer's /go/{token} page (or
     * the straight redirect, for an online-only restaurant) — first click wins,
     * later ones only redirect. One of the two engagement signals: the reminder
     * gates on neither having happened, and the review request triggers 1–3
     * days after the earlier of the two. Distinct from message.clicked_at,
     * which is Resend's email-click webhook.
     *
     * Written in the same statement as `chosenItemId` (`stampClick`), so an
     * offer is engaged exactly when it has a pick.
     */
    clickedAt: ts('clicked_at'),
    /**
     * The guest's own "Redeem in store" tap, made in front of staff. Written
     * exactly once by a conditional UPDATE (`where redeemed_at is null`) that
     * also records the pick — that statement is the whole of "one-time use";
     * there is no staff login and no technical proof staff watched, only the
     * page's copy and a screen that ticks for ten minutes (decisions.md §50).
     * It never frees `offer_customer_active_uq` below: a spent gift is still
     * this guest's gift for this send.
     */
    redeemedAt: ts('redeemed_at'),
    /**
     * The gift the guest picked, and null until they tap a door.
     *
     * A welcome offer carries several gifts and the guest takes **one**: the
     * first door they tap on any of them writes this in the same conditional
     * UPDATE that stamps `clickedAt` or `redeemedAt`, and a door on any other
     * gift is refused from then on (decisions.md §52). So this is non-null
     * exactly when the offer is engaged, and every reader of the two stamps
     * above — counters, `unengaged()`, `engagedAt()`, the claims — kept its
     * meaning when an offer became a choice.
     *
     * An offer of one gift is not picked at issue: `chosenOf` reads its only
     * gift as the answer, and leaving this null keeps "picked" and "engaged"
     * the same fact for every offer.
     *
     * NO ACTION rather than RESTRICT or SET NULL. The item belongs to this
     * offer and goes only when the offer does, by cascade; NO ACTION is checked
     * at the end of that statement, when this row is already gone. Deleting a
     * picked item on its own is a fault, and should fail loudly. Typed through
     * `AnyPgColumn` because `offer_item` points back here.
     */
    chosenItemId: text('chosen_item_id').references((): AnyPgColumn => offerItem.id),
    issuedAt: ts('issued_at').defaultNow().notNull()
    // What the guest was actually given lives in `offer_item`, one row per
    // gift, each with its own snapshot of the template's text, code and link.
    // Those columns were here while an offer was one gift; keeping them beside
    // the items would be two answers to "what is this offer?".
    // Delivery lives in `message`, one row per channel per attempt — an offer
    // can be delivered by email and text, retried, or re-sent, and each of
    // those is a fact with its own timestamp rather than a column here.
  },
  (table) => [
    index('offer_customerId_idx').on(table.customerId),
    // The admin offer list: one restaurant's offers, newest issued first. The
    // bare `restaurant_id` index this replaces contained no ordering, so every
    // page filtered the restaurant's whole history and then sorted it. This
    // contains the old index as its leftmost prefix, so the existence probes
    // and the dashboard aggregate that used it are unaffected.
    index('offer_restaurant_issued_idx').on(table.restaurantId, table.issuedAt),
    /**
     * The two the hourly sequence selects on, and they are *global* — every
     * restaurant at once, ordered by age, windowed on a date. The index above
     * cannot serve either: it leads with `restaurant_id`, so a scan that names
     * no restaurant gets no range out of it and Postgres reads the whole
     * history and sorts it.
     *
     * That was survivable while the job ran one query per kind per hour. The
     * drain re-queries after every page — up to ~98 times an invocation
     * (decisions.md §25) — and the scans come out of the same 60 seconds the
     * sends need, so an unindexed one is not merely slow, it is sends that do
     * not happen. Ordered to match the `order by`, so the page costs a range
     * seek and no sort.
     *
     * Partial on the state each query already requires, which is also what
     * keeps them cheap: the reminder only ever looks at unengaged offers, and
     * the review request only at engaged ones — and an engaged offer leaves
     * the first index for good the moment the guest uses the link, so neither
     * grows with the table's whole history.
     *
     * `offer_unclicked_issued_idx` predates `redeemed_at` and its predicate is
     * a superset of the reminder's (`clicked_at is null and redeemed_at is
     * null`): a redeemed-but-unclicked row stays in it, unread. Cheap while
     * in-store redemptions are a minority of offers; tighten it in a later
     * migration if the reminder scan ever slows. `offer_clicked_idx` still
     * serves the dashboard's clicks-by-day scan; the review scan moved to
     * `offer_engaged_idx`, which keys on the earlier of the two signals — the
     * same expression `engagedAt()` in sending.ts renders, so the scan and
     * the index agree on what "when the guest engaged" means.
     */
    index('offer_unclicked_issued_idx')
      .on(table.issuedAt)
      .where(sql`clicked_at is null`),
    index('offer_clicked_idx')
      .on(table.clickedAt)
      .where(sql`clicked_at is not null`),
    index('offer_engaged_idx')
      .on(sql`least(${table.clickedAt}, ${table.redeemedAt})`)
      .where(sql`clicked_at is not null or redeemed_at is not null`),
    /**
     * The referencing side of `chosen_item_id`, which Postgres does not index
     * on its own. Every `offer_item` delete — the demo purge and the seed wipe
     * both cascade through offers to their items — runs a NO ACTION check for
     * an offer still pointing at the row, and without this that check is a scan
     * of `offer` per item deleted. It also serves the per-offer take-up table,
     * which groups picks by item. Partial, because an unpicked offer is never
     * what either is looking for.
     */
    index('offer_chosen_item_idx')
      .on(table.chosenItemId)
      .where(sql`chosen_item_id is not null`),
    /**
     * One offer per customer **per send**, enforced in the database — forever.
     * An offer is a tracked link with no state that could free the slot:
     * clicking does not spend it, an in-store redemption marks it used but
     * does not vacate it, and nothing expires. A future campaign that wants to
     * re-drop to the same audience therefore needs a new *run*, never a second
     * offer on an old one.
     *
     * Keyed on `coalesce(run_id, campaign_id)`, not on the campaign, and the
     * difference is what decides whether a yearly automation can exist at all.
     * A campaign row is permanent and reused: a birthday campaign's 2027 run
     * would collide with its own 2026 offer and the guest would silently get
     * nothing. A run names one execution, so each send gets its own slot. The
     * welcome offer has no run and falls back to the campaign, which is the
     * same guarantee it has always had — one welcome link per guest, ever.
     *
     * The NAME is load-bearing: the signup flow tells this race apart from a
     * token collision with `constraint.includes('offer_customer_active')`
     * (src/routes/[slug]/vip/+page.server.ts, and fan-out.ts's `ensureOffer`).
     * Renaming it silently turns the adopt-concurrent-offer path into three
     * wasted retries and a 500.
     */
    uniqueIndex('offer_customer_active_uq').on(
      table.customerId,
      sql`coalesce(${table.runId}, ${table.campaignId})`
    ),
    /**
     * The same composite key `message` uses, and for the same reason: an offer
     * can never cite a run belonging to a different campaign.
     *
     * It matters more here than it does there. The index above keys on
     * `coalesce(run_id, campaign_id)`, so a mismatched pair would not merely be
     * untidy — it would silently move a row into the wrong uniqueness bucket,
     * and "one live offer per send" would stop meaning anything for it. MATCH
     * SIMPLE leaves this inert while `run_id` is null, which is every welcome
     * offer.
     */
    foreignKey({
      columns: [table.runId, table.campaignId],
      foreignColumns: [campaignRun.id, campaignRun.campaignId],
      name: 'offer_run_campaign_fk'
    }).onDelete('restrict')
  ]
);

/**
 * One gift inside an offer: an option the guest may pick.
 *
 * An offer is the guest's *grant* — one row, one token, one link in one
 * message, one reminder, one review ask — and these are what it offers. A
 * welcome offer carries one row per active welcome template and the guest
 * picks **one** (`offer.chosen_item_id`); a birthday or broadcast offer carries
 * exactly one, which is its pick by default.
 *
 * Several rows here rather than several `offer` rows, because the offer row is
 * load-bearing in ways an option is not: `offer_customer_active_uq` gives a
 * guest exactly one slot per send, the sequence's windows and claims key on the
 * offer, and the tracked link is one fixed-length URL the SMS templates are
 * assembled against. Three offer rows would have been three welcome gifts
 * (decisions.md §52).
 */
export const offerItem = pgTable(
  'offer_item',
  {
    id: text('id').primaryKey().$defaultFn(uuid),
    offerId: text('offer_id')
      .notNull()
      .references(() => offer.id, { onDelete: 'cascade' }),
    /**
     * The template this gift was issued from. RESTRICT, which is what makes
     * "retire, never delete" the only way to withdraw an offer: the per-offer
     * figures on the automation's page are grouped by this column, so deleting
     * the template would delete the history of everything issued from it.
     */
    templateId: text('template_id')
      .notNull()
      .references(() => offerTemplate.id, { onDelete: 'restrict' }),
    // The template's position at issue time, so the guest's page keeps the
    // order they were sent in even after the owner reorders the set.
    position: integer('position').notNull().default(0),
    // Snapshot of the template's description at issue time.
    description: text('description').notNull(),
    // Snapshot of the template's promoCode, for the same reason as
    // description: retries re-render the message from these rows, and the guest
    // must get the code they were originally promised even if the template has
    // since changed.
    promoCode: text('promo_code'),
    // Snapshot of the template's orderingUrl likewise: the link in a guest's
    // inbox must keep landing where it did when it was sent. Null means the
    // restaurant's own ordering page, read live — that one *is* meant to follow
    // edits (§40: a 302, never a 301).
    orderingUrl: text('ordering_url')
    // Nothing is stamped here. A gift is an option until the guest picks it,
    // and the pick and its engagement are the offer's columns (`chosenItemId`,
    // `clickedAt`, `redeemedAt`) — so every counter, window and claim reads
    // exactly what it read when an offer was one gift.
  },
  (table) => [
    /**
     * One gift per template per offer.
     *
     * It is what makes topping an offer up idempotent: a guest who signs up
     * again after the owner adds a fourth welcome offer gets the fourth added
     * to the offer they already hold (`ensureOfferItems`, ON CONFLICT DO
     * NOTHING), and a concurrent second signup cannot double any of the three
     * they have.
     */
    uniqueIndex('offer_item_offer_template_uq').on(table.offerId, table.templateId),
    // The per-offer figures on an automation's page group by template. Also
    // what the RESTRICT above probes when a template is deleted.
    index('offer_item_template_idx').on(table.templateId)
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
    // Signup phone normalized to E.164. Nullable: rows predating collection
    // have none, and a conflict never backfills.
    phone: text('phone'),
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

/**
 * Every message sent to a guest, on either channel: what was attempted, to
 * whom, and how it went. Successes and failures both — this is the delivery
 * history, not an error log.
 *
 * Guest messaging only. Operational mail (owner invites, sign-in codes, lead
 * alerts) is deliberately absent: it is one-off, the sender sees the outcome on
 * screen as it happens, and Resend's own log is a better place for it than a
 * table every guest-facing query would then have to filter. That is what lets
 * restaurant, customer and campaign all be NOT NULL here.
 *
 * The re-subscribe confirmation sits with them, and `campaign_id` is why: it
 * belongs to no campaign, so there is no honest value for that column. See
 * decisions.md, "Re-subscribing needs proof of inbox ownership".
 *
 * Guest PII (the recipient address) rides on customerId's CASCADE, so the demo
 * purge erases a guest's messages along with the guest — with no operational
 * rows in the table, that covers every row without exception.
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
    // Null for an announcement broadcast, which carries no offer.
    offerId: text('offer_id').references(() => offer.id, { onDelete: 'cascade' }),
    // Every guest message comes from a campaign, the welcome one included.
    // RESTRICT so a campaign can't be deleted out from under its send history.
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaign.id, { onDelete: 'restrict' }),
    /**
     * Which execution of a fan-out sent this, and null for everything else —
     * the welcome send, both scheduled stages, every SMS. Writing it is the
     * claim; see `message_broadcast_claim_uq` below. The foreign key is
     * composite and declared in the table extras, because it also pins the run
     * to this row's campaign.
     */
    runId: text('run_id'),
    // 'email' | 'sms'
    channel: text('channel').notNull(),
    /**
     * Which message in the campaign's sequence this is:
     * 'initial' | 'reminder' | 'review-request'.
     *
     * Deliberately not the campaign's own type — a welcome campaign sends all
     * three about one offer, so `campaign.type` can't tell them apart, and the
     * cron's "has the reminder gone out yet?" lookup depends on the difference.
     * 'initial' rather than 'welcome' because the first send of a birthday,
     * win-back or broadcast campaign is not a welcome.
     */
    kind: text('kind').notNull(),
    // Address or E.164 number exactly as sent.
    recipient: text('recipient').notNull(),
    /**
     * 'sent' | 'failed' for a direct send. A scheduled send starts life as
     * 'pending' — the row is written *before* the provider is called, so the
     * row itself is the claim on that send (see `message_scheduled_send_uq`)
     * — and is settled to 'sent' or 'failed' once the provider answers.
     * 'skipped' is reserved for a fan-out recording per-channel ineligibility.
     */
    status: text('status').notNull(),
    error: text('error'),
    // A retry bumps this on the same row; a genuine re-send is a new row.
    attempts: integer('attempts').notNull().default(1),
    sentAt: ts('sent_at'),
    // Resend email id or Twilio SID — the handle for looking a send up in the
    // provider's console, and what delivery webhooks correlate on.
    providerId: text('provider_id'),
    deliveredAt: ts('delivered_at'),
    clickedAt: ts('clicked_at'),
    createdAt: ts('created_at').defaultNow().notNull()
  },
  (table) => [
    /**
     * One scheduled send per stage per offer per channel. The cron writes this
     * row *before* calling the provider, so winning the insert is what grants
     * the right to send — which is the only way to be sure a retry can't mail
     * the same guest twice, given `recordMessage` swallows its errors.
     *
     * `kind <> 'initial'` is load-bearing twice over. It exempts the welcome
     * send, where a guest who re-submits the signup form genuinely was emailed
     * twice and both rows are the truth. And it keeps the unit of
     * deduplication at *one offer's sequence stage* rather than the campaign,
     * which is the trap decisions.md, "Every offer belongs to a campaign" documents: an offer is a one-shot
     * object, so a perpetual automation can never collide with its own earlier
     * run. `offerId` is nullable and Postgres treats NULLs as distinct, so a
     * future announcement broadcast (no offer) stays unconstrained.
     */
    uniqueIndex('message_scheduled_send_uq')
      .on(table.offerId, table.kind, table.channel)
      .where(sql`kind <> 'initial'`),
    // "Has the reminder for this offer gone out yet?" Still needed despite the
    // index above: that one is partial and cannot serve a kind = 'initial'
    // lookup, which is what the demo dashboard counts.
    index('message_offer_kind_idx').on(table.offerId, table.kind),
    index('message_restaurant_created_idx').on(table.restaurantId, table.createdAt),
    /**
     * The admin retry worklist, and the failure badge on the restaurant page.
     *
     * `status` has no index of its own, so without this both the list and its
     * count walk the restaurant's entire send history — the largest table in
     * the app — to return a handful of rows.
     *
     * Unlike `message_stale_claim_idx` below, this one is not near-empty: a
     * failed row never leaves the predicate. It holds a healthy ledger's bounce
     * and complaint tail, low single-digit percent, so it stays a small
     * fraction of `message_restaurant_created_idx` rather than a second copy of
     * it. The predicate names only `status` so the same index serves the
     * per-restaurant page and the count beside the link to it.
     */
    index('message_failed_idx')
      .on(table.restaurantId, table.createdAt)
      .where(sql`status = 'failed'`),
    // The Resend webhook's only lookup key.
    index('message_provider_idx').on(table.providerId),
    /**
     * The broadcast claim: one send per recipient per run. Winning this insert
     * is what grants the right to mail someone, so a drain that dies at
     * recipient 4,000 of 10,000 resumes without mailing the first 4,000 again.
     *
     * The predicate is **not** what makes this unique — NULLs are already
     * distinct in a btree unique index, so a full index would behave
     * identically. It is here to keep the index off every welcome, reminder and
     * review-request row, which is most of the table. Do not "simplify" it away
     * on the theory that it is doing correctness work.
     *
     * Why the run and not the campaign: decisions.md, "A broadcast is a run,
     * and the run names the claim".
     */
    uniqueIndex('message_broadcast_claim_uq')
      .on(table.runId, table.customerId, table.channel)
      .where(sql`run_id is not null`),
    /**
     * The stale-claim sweep, which runs every minute forever looking for
     * claims a dead Worker abandoned — and normally finds none.
     *
     * The predicate matches that query exactly, so the index holds *only*
     * in-flight claims: a row enters when it is claimed and leaves the moment
     * it settles, seconds later. It is therefore permanently near-empty
     * (kilobytes) however much send history accumulates.
     *
     * `status = 'pending'` alone, with no `run_id is not null`: the sweep covers
     * every abandoned claim, not just broadcast ones, so `pending` means "in
     * flight right now" for the whole ledger. That is what keeps this index
     * near-empty — the predicate is genuinely transient rather than merely
     * narrow.
     *
     * Without it the sweep is a sequential scan of the whole ledger — 2ms at
     * 20k rows, growing linearly and unboundedly, every minute, to return
     * nothing. Measured at 0.03ms with it.
     */
    index('message_stale_claim_idx')
      .on(table.createdAt)
      .where(sql`status = 'pending'`),
    /**
     * A broadcast row can never cite a run belonging to a different campaign.
     * MATCH SIMPLE semantics mean this is not enforced at all while `run_id` is
     * null — which is every non-broadcast row — and fully enforced the moment a
     * run is named.
     */
    foreignKey({
      columns: [table.runId, table.campaignId],
      foreignColumns: [campaignRun.id, campaignRun.campaignId],
      name: 'message_run_campaign_fk'
    }).onDelete('restrict')
  ]
);

/**
 * Manually entered or Places-refreshed Google review totals. The first entry
 * for a restaurant is its starting count; net-new is latest minus first.
 */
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
 * One row per scheduled job, proving it is still alive.
 *
 * A run that fails leaves evidence — a `failed` message row the admin can see.
 * A run that never happens leaves none, which is the whole reason this table
 * exists: staleness here is the only signal that the cron Worker stopped.
 *
 * **A missing row means "never ran", and never alerts.** On a freshly migrated
 * database there is no row until the first success, and nothing distinguishes
 * "never deployed" from "deployed a minute ago" — so the alert is only ever
 * raised against a job that has succeeded at least once. The admin dashboard
 * shows the absence as its own neutral state rather than as an outage.
 */
export const jobRun = pgTable('job_run', {
  // 'sequence' | 'birthdays' | 'broadcast-drain' — see JOBS in
  // src/lib/server/job-health.ts, which is also where the ring of watchers is.
  job: text('job').primaryKey(),
  lastSuccessAt: ts('last_success_at').notNull(),
  // Non-null while an outage alert is open; the value is when the last one
  // went out, which is what the re-alert cooldown is measured against. No
  // separate "alerting since" column: lastSuccessAt is frozen for the length
  // of an outage, so it already is the start.
  alertedAt: ts('alerted_at'),
  // Written only on the down-to-up edge, carrying the pre-outage lastSuccessAt
  // so the recovery mail can say how long the job was gone. It exists because
  // one statement has to report the *previous* alerting state, and the obvious
  // way to do that — a CTE snapshot — is wrong under concurrency (see
  // recordJobSuccess).
  recoveredFrom: ts('recovered_from')
});

/**
 * Which restaurants an account can reach.
 *
 * Replaces a `user.restaurant_id` scalar, which allowed exactly one and meant a
 * two-location owner needed two email addresses and had to sign out to switch
 * between their own restaurants.
 *
 * Role stays on `user` and answers *what kind* of account this is; membership
 * answers *which restaurants*. Nothing here carries a role, because there is no
 * case for being an owner at one restaurant and staff at another — a staff
 * login's identity is a restaurant (`slug@staff.customersfly.com`), so it has
 * exactly one row here and always will.
 *
 * Hand-written here rather than in `auth.schema.ts` on purpose. That file is
 * regenerated by `npm run auth:schema`, and Better Auth has no foreign-key
 * concept, so a reference declared there would be silently dropped on the next
 * regeneration. Declared here, both foreign keys are permanent.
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
    // One row per pair: granting access twice is the same access, and a
    // duplicate would double every owner in the admin's list.
    uniqueIndex('restaurant_member_user_restaurant_uq').on(table.userId, table.restaurantId),
    // The reverse lookup — this restaurant's owners — which the admin list and
    // the restaurant detail page both run. The unique index above leads with
    // user_id, so it cannot serve this direction.
    index('restaurant_member_restaurant_idx').on(table.restaurantId)
  ]
);

export * from './auth.schema';
