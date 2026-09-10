import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from './db';
import { campaign, message, offerTemplate } from './db/schema';
import { uniqueViolationConstraint } from './validation';

/**
 * Campaigns and the message ledger.
 *
 * Every offer comes from a campaign. A restaurant's automations are permanent
 * campaign rows pointing at a library template — so the signup flow, the demo
 * seed, the admin form and the owner's own edits all read and write the text
 * through the same two rows instead of a column.
 */

/**
 * The automations a restaurant permanently owns, one row each.
 *
 * Each needs its own partial unique index on `campaign (restaurant_id) where
 * type = '…'`: that index is the arbiter `ensureCampaign`'s ON CONFLICT infers,
 * and it is what makes "one live offer per customer per automation" fall out of
 * `offer_customer_active_uq`. Adding a value here without adding the index
 * makes the upsert throw 42P10 rather than fail quietly, which is the right way
 * round.
 */
export const AUTOMATION_TYPES = ['welcome', 'birthday'] as const;

export type AutomationType = (typeof AUTOMATION_TYPES)[number];

/**
 * One branded sign in a partner business's window, and the offer it hands out.
 *
 * Deliberately **not** an entry in `AUTOMATION_TYPES` above, which is a list of
 * campaigns a restaurant owns exactly one of: `AUTOMATION_DEFAULTS`, the
 * `[type]` route's validation and `ensureCampaign`'s ON CONFLICT arbiter are
 * all keyed on that shape. A restaurant has as many partner campaigns as it
 * has signs, they are created explicitly rather than upserted, and
 * `campaign_partner_key_uq` is what makes one URL name one row.
 *
 * The type is its own value rather than a column on the welcome campaign
 * because that is what keeps it invisible: every existing query filters
 * `campaign.type` to a literal or a list, so a partner row reaches only the
 * surfaces widened for it on purpose (decisions.md §52).
 */
export const PARTNER_TYPE = 'partner';

/**
 * The campaigns whose offer is issued **at signup**, from a page a guest
 * scanned: the restaurant's own welcome campaign and every partner sign.
 *
 * One constant because two questions have to give the same answer, and both
 * would otherwise be written as a filter. "Which offer does a returning guest
 * already hold?" — the signup flow re-sends whichever of these they were given
 * first, whichever door they came back through, which is what keeps one
 * welcome offer per person true across many signs. And "which offers are a
 * restaurant's signup funnel?" — the dashboard's engagement tiles, which would
 * silently drop every partner-sourced click if they stayed scoped to the
 * welcome campaign alone.
 */
export const SIGNUP_CAMPAIGN_TYPES = ['welcome', PARTNER_TYPE] as const;

export interface AutomationCampaign {
  campaignId: string;
  templateId: string;
  description: string;
  /** Optional literal code the guest uses at the restaurant's ordering site. */
  promoCode: string | null;
  /** This offer's own online destination; null means the restaurant's ordering page. */
  orderingUrl: string | null;
  channels: string;
  /**
   * The reminder and review-request stages' channels, one column each. The
   * reminder's is meaningful on welcome and birthday rows and the review's on
   * the welcome row alone (`STAGE_CAMPAIGN_TYPES` in sequence.ts) — the stages
   * hang off the issuing campaign rather than owning one of their own
   * (decisions.md §6) — but both are selected for every type because the
   * columns exist on every row and branching here would only move the "which
   * types is this real for?" question somewhere less obvious.
   */
  reminderChannels: string;
  reviewChannels: string;
  /** 'active' while it is sending; an automation the owner switched off is 'draft'. */
  status: string;
}

/** A restaurant's campaign of one automation type, and the text it sends. */
export async function findCampaign(
  restaurantId: string,
  type: AutomationType
): Promise<AutomationCampaign | undefined> {
  const [row] = await db
    .select({
      campaignId: campaign.id,
      templateId: offerTemplate.id,
      description: offerTemplate.description,
      promoCode: offerTemplate.promoCode,
      orderingUrl: offerTemplate.orderingUrl,
      channels: campaign.channels,
      reminderChannels: campaign.reminderChannels,
      reviewChannels: campaign.reviewChannels,
      status: campaign.status
    })
    .from(campaign)
    .innerJoin(offerTemplate, eq(offerTemplate.id, campaign.templateId))
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .limit(1);
  return row;
}

/** The restaurant's welcome campaign and the text it sends, or undefined. */
export function findWelcomeCampaign(restaurantId: string) {
  return findCampaign(restaurantId, 'welcome');
}

/** The restaurant's birthday campaign, which the owner may have switched off. */
export function findBirthdayCampaign(restaurantId: string) {
  return findCampaign(restaurantId, 'birthday');
}

/** What each automation is called and how it starts life, when nothing exists yet. */
const AUTOMATION_DEFAULTS: Record<
  AutomationType,
  { name: string; status: string; channels: string }
> = {
  // Active from creation: a restaurant that cannot issue its welcome offer is
  // broken, not merely switched off. On both channels, because the signup form
  // asks for a phone number and takes SMS consent for it — a welcome offer that
  // only ever reached the inbox would be collecting consent it never uses.
  // Migration 0019 said the same thing to the restaurants that already existed.
  welcome: { name: 'Welcome offer', status: 'active', channels: 'both' },
  // Active from creation too, and on both channels. It waited as a draft once,
  // on the reasoning that a birthday text is a second unprompted message on a
  // channel the guest has heard from only at signup — but a draft is a feature
  // nobody bought running at zero, and the automation's whole value is that it
  // fires on a day nobody at the restaurant is watching for. So it ships on,
  // carrying the welcome offer's own text until the owner writes something
  // else, and their page carries the switch for the ones who want it off.
  birthday: { name: 'Birthday offer', status: 'active', channels: 'both' }
};

/**
 * Creates or updates one of a restaurant's automation campaigns and its template.
 *
 * Shared by the admin form, the owner's own edits on the campaigns page, the
 * provisioning path and the demo self-heal, so there is one definition of "this
 * restaurant can issue offers of this kind". Written to survive concurrency
 * without a transaction (neon-http has none): the insert defers to whichever
 * request created the campaign first, and both then converge on updating the
 * same template.
 *
 * **It never writes `status` on an existing row.** That is what lets an owner
 * edit their birthday offer's wording without turning the automation on, and
 * what stops a routine admin save reactivating something deliberately paused.
 * `statusOnCreate` is therefore exactly what it says: the state a row is *born*
 * in, for a caller whose situation is not the one `AUTOMATION_DEFAULTS`
 * describes. It cannot switch an existing campaign on or off.
 */
export async function ensureCampaign(
  restaurantId: string,
  type: AutomationType,
  values: {
    name?: string;
    description: string;
    promoCode?: string | null;
    /** Same three-way contract as `promoCode`: undefined leaves it, null clears it. */
    orderingUrl?: string | null;
    channels?: string;
    statusOnCreate?: string;
  }
): Promise<void> {
  const defaults = AUTOMATION_DEFAULTS[type];
  const name = values.name ?? defaults.name;
  const existing = await findCampaign(restaurantId, type);

  // Only what the caller actually asked to change: `promoCode ?? null` would
  // clear a template's code on every save that doesn't mention it, so
  // undefined leaves it alone and an explicit null clears it.
  const templateValues = {
    name,
    description: values.description,
    ...(values.promoCode === undefined ? {} : { promoCode: values.promoCode }),
    ...(values.orderingUrl === undefined ? {} : { orderingUrl: values.orderingUrl })
  };

  if (existing) {
    await db
      .update(offerTemplate)
      .set(templateValues)
      .where(eq(offerTemplate.id, existing.templateId));
    if (values.channels && values.channels !== existing.channels) {
      await db
        .update(campaign)
        .set({ channels: values.channels })
        .where(eq(campaign.id, existing.campaignId));
    }
    return;
  }

  const [template] = await db
    .insert(offerTemplate)
    .values({
      restaurantId,
      name,
      description: values.description,
      promoCode: values.promoCode ?? null,
      orderingUrl: values.orderingUrl ?? null
    })
    .returning({ id: offerTemplate.id });

  let created;
  try {
    created = await db
      .insert(campaign)
      .values({
        restaurantId,
        type,
        name,
        templateId: template.id,
        channels: values.channels ?? defaults.channels,
        status: values.statusOnCreate ?? defaults.status
      })
      // A concurrent request may have created this campaign between the lookup
      // above and here; the partial unique index arbitrates and we defer.
      // `where` here is the arbiter predicate — it has to match the index's own
      // (`on conflict (restaurant_id) where type = '…' do nothing`), or
      // Postgres can't tell which index to infer. Built from `type` for that
      // reason: a hardcoded predicate would silently stop matching for the
      // second automation.
      .onConflictDoNothing({
        target: [campaign.restaurantId],
        where: sql`type = ${type}`
      })
      .returning({ id: campaign.id });
  } catch (e) {
    // Losing the race is handled below; this is the other way out — a real
    // error, with the template already committed and nothing pointing at it.
    // The admin create path would sweep it up by deleting the restaurant, but
    // the demo self-heal keeps its restaurant, so there the orphan is forever.
    try {
      await db.delete(offerTemplate).where(eq(offerTemplate.id, template.id));
    } catch (cleanup) {
      console.error(`offers: could not remove an orphaned ${type} template`, cleanup);
    }
    throw e;
  }

  if (created.length === 0) {
    // They won. Point the surviving campaign's template at this text so the
    // caller's intent still lands, and drop the template we no longer need.
    const winner = await findCampaign(restaurantId, type);
    if (winner) {
      await db
        .update(offerTemplate)
        .set(templateValues)
        .where(eq(offerTemplate.id, winner.templateId));
    }
    await db.delete(offerTemplate).where(eq(offerTemplate.id, template.id));
  }
}

/** The welcome campaign, which every restaurant must have to take signups. */
export function ensureWelcomeCampaign(
  restaurantId: string,
  values: {
    name?: string;
    description: string;
    promoCode?: string | null;
    orderingUrl?: string | null;
    channels?: string;
  }
): Promise<void> {
  return ensureCampaign(restaurantId, 'welcome', values);
}

/**
 * The birthday campaign, created sending on both channels (decisions.md §45).
 *
 * It carries no default wording of its own: provisioning hands it the welcome
 * offer's text, which is a real offer an admin typed for this restaurant rather
 * than a sentence we wrote for every restaurant — and one already sized to fit
 * a text message. The owner rewords it on their Campaigns page.
 *
 * A caller filling in a gap rather than provisioning passes
 * `statusOnCreate: 'draft'`: on-by-default is a statement about restaurants set
 * up from now on, not about one whose row happens to be missing.
 */
export function ensureBirthdayCampaign(
  restaurantId: string,
  values: {
    name?: string;
    description: string;
    promoCode?: string | null;
    orderingUrl?: string | null;
    channels?: string;
    statusOnCreate?: string;
  }
): Promise<void> {
  return ensureCampaign(restaurantId, 'birthday', values);
}

/**
 * A partner sign: an automation campaign plus the two things that make it a
 * sign rather than an automation — the URL segment it answers on and the
 * partner's own name, which is what the guest reads and what the owner's card
 * is titled.
 */
export interface PartnerCampaign extends AutomationCampaign {
  /** The URL segment: `/{slug}/vip/{key}`. Immutable — it is printed. */
  key: string;
  /** The partner business's name, as an admin typed it. */
  name: string;
  createdAt: Date;
}

/** The select every partner lookup shares — `findCampaign`'s, plus the sign's own columns. */
const partnerColumns = {
  campaignId: campaign.id,
  templateId: offerTemplate.id,
  description: offerTemplate.description,
  promoCode: offerTemplate.promoCode,
  orderingUrl: offerTemplate.orderingUrl,
  channels: campaign.channels,
  reminderChannels: campaign.reminderChannels,
  reviewChannels: campaign.reviewChannels,
  status: campaign.status,
  key: sql<string>`${campaign.key}`,
  name: campaign.name,
  createdAt: campaign.createdAt
};

/**
 * The sign at `/{slug}/vip/{key}`, or undefined.
 *
 * `campaign_partner_key_uq` is what makes this one row rather than the first of
 * several — the signup route hands an attacker-controlled segment straight to
 * it, and a printed sign must resolve to one offer or none.
 */
export async function findPartnerCampaign(
  restaurantId: string,
  key: string
): Promise<PartnerCampaign | undefined> {
  const [row] = await db
    .select(partnerColumns)
    .from(campaign)
    .innerJoin(offerTemplate, eq(offerTemplate.id, campaign.templateId))
    .where(
      and(
        eq(campaign.restaurantId, restaurantId),
        eq(campaign.type, PARTNER_TYPE),
        eq(campaign.key, key)
      )
    )
    .limit(1);
  return row;
}

/** Every sign this restaurant has, oldest first — the order they went up in. */
export async function listPartnerCampaigns(restaurantId: string): Promise<PartnerCampaign[]> {
  return db
    .select(partnerColumns)
    .from(campaign)
    .innerJoin(offerTemplate, eq(offerTemplate.id, campaign.templateId))
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, PARTNER_TYPE)))
    .orderBy(campaign.createdAt);
}

/**
 * Every campaign of this restaurant that issues an offer at signup — its
 * welcome campaign and each of its signs.
 *
 * Ids rather than rows: both callers want them for an `inArray` and neither
 * reads the text. An empty array means the data is broken (every restaurant
 * has a welcome campaign), which each caller answers in its own terms.
 */
export async function signupCampaignIds(restaurantId: string): Promise<string[]> {
  const rows = await db
    .select({ id: campaign.id })
    .from(campaign)
    .where(
      and(
        eq(campaign.restaurantId, restaurantId),
        inArray(campaign.type, [...SIGNUP_CAMPAIGN_TYPES])
      )
    );
  return rows.map((r) => r.id);
}

/**
 * Creates one partner sign: its offer template and the campaign that points at
 * it. Admin-only, and the only writer of `campaign.key`.
 *
 * Not `ensureCampaign`: that helper is an upsert keyed on "this restaurant's
 * campaign of this type", which is exactly the shape a restaurant with many
 * signs does not have. A key already in use is a *refusal* rather than an
 * update, because the alternative silently repoints a code already printed and
 * hanging in someone's window.
 *
 * The three channel columns are copied from the welcome campaign rather than
 * defaulted, so a sign sends what the restaurant's own signup page sends —
 * including a restaurant whose owner turned the welcome text off. It is the
 * same offer through a different door, and starting a sign on channels the
 * owner has already declined would be a decision made for them.
 */
export async function createPartnerCampaign(
  restaurantId: string,
  values: {
    key: string;
    name: string;
    description: string;
    promoCode?: string | null;
    orderingUrl?: string | null;
  }
): Promise<{ ok: true; campaignId: string } | { ok: false; reason: 'key-taken' | 'no-welcome' }> {
  // A sign is a second door onto the welcome offer, so a restaurant without one
  // has nothing for it to be a door onto — and no channels to copy.
  const welcome = await findWelcomeCampaign(restaurantId);
  if (!welcome) return { ok: false, reason: 'no-welcome' };

  const [template] = await db
    .insert(offerTemplate)
    .values({
      restaurantId,
      name: values.name,
      description: values.description,
      promoCode: values.promoCode ?? null,
      orderingUrl: values.orderingUrl ?? null
    })
    .returning({ id: offerTemplate.id });

  try {
    const [created] = await db
      .insert(campaign)
      .values({
        restaurantId,
        type: PARTNER_TYPE,
        key: values.key,
        name: values.name,
        templateId: template.id,
        channels: welcome.channels,
        reminderChannels: welcome.reminderChannels,
        reviewChannels: welcome.reviewChannels,
        // A sign goes up switched on: an admin creates one because a sign is
        // about to hang in a window, and a draft would take scans and give
        // the guest the ordinary welcome offer with nobody told.
        status: 'active'
      })
      .returning({ id: campaign.id });
    return { ok: true, campaignId: created.id };
  } catch (e) {
    // The template is committed and nothing points at it — drop it, the same
    // clean-up `ensureCampaign` does on its own losing path.
    try {
      await db.delete(offerTemplate).where(eq(offerTemplate.id, template.id));
    } catch (cleanup) {
      console.error('offers: could not remove an orphaned partner template', cleanup);
    }
    if (uniqueViolationConstraint(e)?.includes('campaign_partner_key')) {
      return { ok: false, reason: 'key-taken' };
    }
    throw e;
  }
}

/**
 * Edits one sign's offer text, the owner's half of a partner campaign.
 *
 * Same three-way contract as `ensureCampaign`'s template write — undefined
 * leaves a field alone, an explicit null clears it — so a form that does not
 * render the Link field cannot wipe a link (§51's lesson, applied here too).
 * False when there is no sign on that key.
 */
export async function savePartnerCampaign(
  restaurantId: string,
  key: string,
  values: {
    description: string;
    promoCode?: string | null;
    orderingUrl?: string | null;
  }
): Promise<boolean> {
  const found = await findPartnerCampaign(restaurantId, key);
  if (!found) return false;
  await db
    .update(offerTemplate)
    .set({
      description: values.description,
      ...(values.promoCode === undefined ? {} : { promoCode: values.promoCode }),
      ...(values.orderingUrl === undefined ? {} : { orderingUrl: values.orderingUrl })
    })
    .where(eq(offerTemplate.id, found.templateId));
  return true;
}

export interface MessageRecord {
  channel: 'email' | 'sms';
  /** Which message in the campaign's sequence; see `message.kind`. */
  kind: 'initial' | 'reminder' | 'review-request';
  recipient: string;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  // Required, because the ledger only holds guest messages: every one of them
  // is to a customer of a restaurant, sent by a campaign.
  restaurantId: string;
  customerId: string;
  campaignId: string;
  /** Absent for an announcement broadcast, which carries no offer. */
  offerId?: string | null;
  providerId?: string | null;
  error?: string | null;
}

/**
 * Records one send attempt. Never throws: a message that went out is a fact
 * whether or not we managed to write it down, and losing the response to a
 * logging failure would be the worse outcome.
 */
export async function recordMessage(record: MessageRecord): Promise<void> {
  try {
    await db.insert(message).values({
      ...record,
      sentAt: record.status === 'sent' ? new Date() : null
    });
  } catch (e) {
    console.error(`message: could not record ${record.channel} ${record.kind}`, e);
  }
}

/**
 * A scheduled send about one specific offer. `offerId` is required because it
 * is half the claim key — a stage with no offer has nothing to be at-most-once
 * about.
 */
export interface MessageClaim {
  channel: 'email' | 'sms';
  kind: 'reminder' | 'review-request';
  recipient: string;
  restaurantId: string;
  customerId: string;
  campaignId: string;
  offerId: string;
}

/**
 * Takes the right to send, by writing the ledger row before the send happens.
 * Returns the row id, or null when this stage was already claimed.
 *
 * Deliberately the opposite of `recordMessage` in two ways. It runs first
 * rather than last, because a scheduled job that sends and then records will
 * re-send forever if the record fails. And it **throws** on a database error:
 * a claim we could not write is a send we must not make.
 *
 * Note that *any* existing row blocks, including a failed one. The cron must
 * not re-mail a bad address every hour; re-sending a failure is the admin's
 * decision, not the schedule's.
 */
export async function claimMessage(claim: MessageClaim): Promise<string | null> {
  const [row] = await db
    .insert(message)
    .values({ ...claim, status: 'pending' })
    // The `where` is the arbiter predicate, not a filter: it has to match
    // `message_scheduled_send_uq`'s own predicate verbatim or Postgres cannot
    // work out which index to infer the conflict from.
    .onConflictDoNothing({
      target: [message.offerId, message.kind, message.channel],
      where: sql`kind <> 'initial'`
    })
    .returning({ id: message.id });
  return row?.id ?? null;
}

/**
 * One recipient of one broadcast run.
 *
 * `runId` is required because it *is* the claim: naming the execution is what
 * separates "this run already reached Alice" from "Alice has been reached
 * before". Requiring it in the type is what stops a future caller quietly
 * dropping it, which is the failure mode a separate claim table would have
 * guarded against — see decisions.md, "A broadcast is a run, and the run names
 * the claim".
 *
 * `kind` is `'initial'` because a blast's first message is an initial one like
 * any other; `campaign.type` already records that it was a blast.
 *
 * `channel` is part of the claim key, so a recipient on 'both' holds one row per
 * channel and the two are claimed independently — a text that fails does not
 * cost the email its row, and a run resumed after a crash re-sends neither.
 */
export interface BroadcastClaim {
  channel: 'email' | 'sms';
  kind: 'initial';
  recipient: string;
  restaurantId: string;
  customerId: string;
  campaignId: string;
  runId: string;
  /** Null for an announcement, which carries no offer. */
  offerId?: string | null;
}

/**
 * Takes the right to mail one recipient in one run. Returns the row id, or null
 * when this run already reached them.
 *
 * Throws on a database error, exactly like `claimMessage` and for the same
 * reason: a claim we could not write is a send we must not make.
 */
export async function claimBroadcastMessage(claim: BroadcastClaim): Promise<string | null> {
  const [row] = await db
    .insert(message)
    .values({ ...claim, status: 'pending' })
    // Arbiter predicate, not a filter — it has to imply
    // `message_broadcast_claim_uq`'s own predicate or Postgres cannot work out
    // which index to infer the conflict from.
    .onConflictDoNothing({
      target: [message.runId, message.customerId, message.channel],
      where: sql`run_id is not null`
    })
    .returning({ id: message.id });
  return row?.id ?? null;
}

/**
 * Gives back a claim that was never spent.
 *
 * The *only* legitimate caller is a send the provider declined on our own
 * limits, where nothing went out and the recipient is still owed their mail.
 * Settling those `failed` instead would drop them from the run permanently,
 * because the drain's anti-join tests whether a row exists, not its status.
 *
 * Never use this for a send that failed on its merits — a bad address must stay
 * in the ledger, or the next tick simply tries it again forever.
 */
export async function releaseClaim(id: string): Promise<void> {
  try {
    await db.delete(message).where(eq(message.id, id));
  } catch (e) {
    // Leaves a `pending` row, which the stale sweep will settle as failed. That
    // costs one recipient their mail; throwing here would cost the whole batch.
    console.error(`offers: releasing claim ${id} failed: ${e instanceof Error ? e.message : e}`);
  }
}

/**
 * Settles a claimed row once the provider has answered. Never throws, for the
 * same reason `recordMessage` doesn't: the mail either went or it didn't, and
 * losing that fact is better than losing the run. A swallowed failure leaves a
 * stuck 'pending' row, which is a send that didn't happen twice — visible, and
 * the safer direction to fail in.
 *
 * Leaves `attempts` alone: the claim starts it at 1, and bumping it belongs to
 * whatever retries a failure later.
 */
export async function settleMessage(
  id: string,
  outcome: {
    /** 'skipped' when the claim was taken but the send became inappropriate. */
    status: 'sent' | 'failed' | 'skipped';
    providerId?: string | null;
    error?: string | null;
  }
): Promise<void> {
  try {
    await db
      .update(message)
      .set({
        status: outcome.status,
        providerId: outcome.providerId ?? null,
        error: outcome.error ?? null,
        sentAt: outcome.status === 'sent' ? new Date() : null
      })
      .where(eq(message.id, id));
  } catch (e) {
    console.error(`message: could not settle ${id} as ${outcome.status}`, e);
  }
}
