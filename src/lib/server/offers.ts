import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from './db';
import { campaign, message, offerItem, offerTemplate } from './db/schema';
import type { PlannedItem } from './offer-items';

/**
 * The automations a restaurant permanently owns, one row each. Each needs its
 * own partial unique index on `campaign (restaurant_id) where type = '…'`: that
 * is the arbiter `ensureCampaign`'s ON CONFLICT infers, and without it the
 * upsert throws 42P10.
 */
export const AUTOMATION_TYPES = ['welcome', 'birthday', 'referral'] as const;

export type AutomationType = (typeof AUTOMATION_TYPES)[number];

/**
 * How many offers one welcome may hand a guest at once. Counts active offers,
 * so retiring one makes room. The birthday set is one, enforced by the actions.
 */
export const MAX_WELCOME_OFFERS = 5;

/** One offer in an automation's set, as the owner's page and the issuer read it. */
export interface AutomationTemplate {
  id: string;
  position: number;
  /** Admin-facing label, never shown to guests. */
  name: string;
  description: string;
  /** Optional literal code the guest uses at the restaurant's ordering site. */
  promoCode: string | null;
  /** This offer's own online destination; null means the restaurant's ordering page. */
  orderingUrl: string | null;
  /** Set once the owner retired it: no longer issued, and its figures kept. */
  retiredAt: Date | null;
}

export interface AutomationCampaign {
  campaignId: string;
  /**
   * Every offer this automation currently issues, in the guest's order. Never
   * empty: `findCampaign` reports a campaign whose whole set is retired as absent.
   */
  offers: AutomationTemplate[];
  /** The first offer in the set, flattened. Derived from `offers[0]`, never stored. */
  templateId: string;
  description: string;
  promoCode: string | null;
  orderingUrl: string | null;
  channels: string;
  /**
   * The reminder and review-request stages' channels. Selected for every type
   * although only some types send each stage (`STAGE_CAMPAIGN_TYPES` in sequence.ts).
   */
  reminderChannels: string;
  reviewChannels: string;
  /** 'active' while it is sending; an automation the owner switched off is 'draft'. */
  status: string;
  /** Referral only: how many rewards one guest may earn. Null reads as the default. */
  rewardCap: number | null;
}

/**
 * One automation's offers, in the order they are issued and shown. Position is
 * not unique per campaign (a reorder needs the intermediate state), so
 * `created_at` breaks ties. Retired offers come last when asked for at all.
 */
export async function automationTemplates(
  campaignId: string,
  opts: { includeRetired?: boolean } = {}
): Promise<AutomationTemplate[]> {
  const rows = await db
    .select({
      id: offerTemplate.id,
      position: offerTemplate.position,
      name: offerTemplate.name,
      description: offerTemplate.description,
      promoCode: offerTemplate.promoCode,
      orderingUrl: offerTemplate.orderingUrl,
      retiredAt: offerTemplate.retiredAt
    })
    .from(offerTemplate)
    .where(
      opts.includeRetired
        ? eq(offerTemplate.campaignId, campaignId)
        : and(eq(offerTemplate.campaignId, campaignId), isNull(offerTemplate.retiredAt))
    )
    .orderBy(
      sql`${offerTemplate.retiredAt} is not null`,
      asc(offerTemplate.position),
      asc(offerTemplate.createdAt)
    );
  return rows;
}

/**
 * A restaurant's campaign of one automation type, and the offers it sends.
 * A campaign whose every offer is retired reads as absent: `requireWelcome`
 * turns that into "not set up yet" rather than minting an empty offer.
 */
export async function findCampaign(
  restaurantId: string,
  type: AutomationType
): Promise<AutomationCampaign | undefined> {
  const [row] = await db
    .select({
      campaignId: campaign.id,
      channels: campaign.channels,
      reminderChannels: campaign.reminderChannels,
      reviewChannels: campaign.reviewChannels,
      status: campaign.status,
      rewardCap: campaign.rewardCap
    })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .limit(1);
  if (!row) return undefined;

  const offers = await automationTemplates(row.campaignId);
  const first = offers[0];
  if (!first) return undefined;

  return {
    ...row,
    offers,
    templateId: first.id,
    description: first.description,
    promoCode: first.promoCode,
    orderingUrl: first.orderingUrl
  };
}

/** Every gift a guest signing up now would be handed, in order. */
export function plannedItemsFor(offers: AutomationTemplate[]): PlannedItem[] {
  return offers.map((o, index) => ({
    templateId: o.id,
    // The rank in the set as it stands, not the stored `position`, which is
    // rewritten on every reorder and retire.
    position: index,
    description: o.description,
    promoCode: o.promoCode,
    orderingUrl: o.orderingUrl
  }));
}

/** The restaurant's welcome campaign and the text it sends, or undefined. */
export function findWelcomeCampaign(restaurantId: string) {
  return findCampaign(restaurantId, 'welcome');
}

/** The restaurant's birthday campaign, which the owner may have switched off. */
export function findBirthdayCampaign(restaurantId: string) {
  return findCampaign(restaurantId, 'birthday');
}

/** The restaurant's referral programme and the reward it pays, which the owner may have switched off. */
export function findReferralCampaign(restaurantId: string) {
  return findCampaign(restaurantId, 'referral');
}

/** What each automation is called and how it starts life, when nothing exists yet. */
const AUTOMATION_DEFAULTS: Record<
  AutomationType,
  { name: string; status: string; channels: string }
> = {
  // Welcome and birthday start active on both channels.
  welcome: { name: 'Welcome offer', status: 'active', channels: 'both' },
  birthday: { name: 'Birthday offer', status: 'active', channels: 'both' },
  // Ready but off: the restaurant has to honour the reward, so it is switched on
  // with each one, never for them.
  referral: { name: 'Refer a friend', status: 'draft', channels: 'both' }
};

/**
 * The id of an automation's first offer, derived from its campaign. A derived
 * key is what makes `ensureCampaign` race-free without a transaction (neon-http
 * has none): two concurrent inserts hit the same primary key and one updates.
 * Only the seed carries a derived id; offers added later get uuids.
 */
const seedTemplateId = (campaignId: string, n = 1) => `${campaignId}-offer-${n}`;

/**
 * Makes sure an automation carries a code-defined offer at position `n - 1`,
 * under a derived id like `ensureCampaign` gives the first. For configuration
 * that lives in code and ships a set (the demo restaurant). Call it after
 * `ensureCampaign`.
 */
export async function ensureSeedTemplate(
  restaurantId: string,
  type: AutomationType,
  n: number,
  values: {
    name: string;
    description: string;
    promoCode: string | null;
    orderingUrl?: string | null;
  }
): Promise<void> {
  const row = await findCampaignRow(restaurantId, type);
  if (!row) throw new Error(`offers: there is no ${type} campaign to add an offer to`);
  const set = {
    name: values.name,
    description: values.description,
    promoCode: values.promoCode,
    orderingUrl: values.orderingUrl ?? null,
    position: n - 1,
    retiredAt: null
  };
  await db
    .insert(offerTemplate)
    .values({ id: seedTemplateId(row.id, n), restaurantId, campaignId: row.id, ...set })
    .onConflictDoUpdate({ target: offerTemplate.id, set });
}

/**
 * A restaurant's campaign row of one type, whatever offers it has, including
 * none active. `findCampaign` reports that state as absent, which is wrong for
 * the actions that fix it.
 */
export async function findCampaignRow(restaurantId: string, type: AutomationType) {
  const [row] = await db
    .select({ id: campaign.id, channels: campaign.channels, status: campaign.status })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .limit(1);
  return row;
}

/**
 * Creates or updates one of a restaurant's automation campaigns and the first
 * offer in its set. Shared by the admin form, provisioning and the demo
 * self-heal; the owner's own edits go through `saveAutomationTemplate`.
 *
 * It never writes `status` on an existing row: `statusOnCreate` is the state a
 * row is born in and cannot switch an existing campaign on or off.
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

  // undefined leaves a column alone, an explicit null clears it.
  const templateValues = {
    name,
    description: values.description,
    ...(values.promoCode === undefined ? {} : { promoCode: values.promoCode }),
    ...(values.orderingUrl === undefined ? {} : { orderingUrl: values.orderingUrl })
  };

  const existing = await findCampaignRow(restaurantId, type);
  let campaignId = existing?.id;

  if (!campaignId) {
    const created = await db
      .insert(campaign)
      .values({
        restaurantId,
        type,
        name,
        channels: values.channels ?? defaults.channels,
        status: values.statusOnCreate ?? defaults.status
      })
      // `where` is the arbiter predicate: it must match the partial unique
      // index's own or Postgres cannot tell which index to infer.
      .onConflictDoNothing({
        target: [campaign.restaurantId],
        where: sql`type = ${type}`
      })
      .returning({ id: campaign.id });
    campaignId = created[0]?.id ?? (await findCampaignRow(restaurantId, type))?.id;
    if (!campaignId) throw new Error(`offers: could not create the ${type} campaign`);
  } else if (values.channels && values.channels !== existing?.channels) {
    await db.update(campaign).set({ channels: values.channels }).where(eq(campaign.id, campaignId));
  }

  // Only the set's first offer is written; the rest of the set stays untouched.
  const [first] = await automationTemplates(campaignId);
  if (first) {
    await db.update(offerTemplate).set(templateValues).where(eq(offerTemplate.id, first.id));
    return;
  }

  // `retiredAt` and `position` are written on the conflict path too, so a
  // campaign whose whole set was retired comes back able to send.
  await db
    .insert(offerTemplate)
    .values({
      id: seedTemplateId(campaignId),
      restaurantId,
      campaignId,
      position: 0,
      name,
      description: values.description,
      promoCode: values.promoCode ?? null,
      orderingUrl: values.orderingUrl ?? null
    })
    .onConflictDoUpdate({
      target: offerTemplate.id,
      set: { ...templateValues, position: 0, retiredAt: null }
    });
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
 * The birthday campaign. It carries no default wording of its own: provisioning
 * hands it the welcome offer's text. A caller filling in a gap rather than
 * provisioning passes `statusOnCreate: 'draft'`.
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
 * The referral programme: the reward a guest earns when a friend they invited
 * uses their welcome gift. Born switched off, like the migration's rows. The
 * cap is left null, which reads as the default.
 */
export function ensureReferralCampaign(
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
  return ensureCampaign(restaurantId, 'referral', values);
}

/**
 * Why an edit to an automation's offer set was refused. `missing` covers both
 * "no such offer" and "not this restaurant's": every writer scopes its WHERE by
 * restaurant and campaign.
 */
export type OfferSetFailure = 'missing' | 'cap' | 'last';

export type OfferSetResult = { ok: true } | { ok: false; reason: OfferSetFailure };

/** This campaign's offers, active and retired, scoped to its restaurant. */
function ownedBy(restaurantId: string, campaignId: string) {
  return and(
    eq(offerTemplate.restaurantId, restaurantId),
    eq(offerTemplate.campaignId, campaignId)
  );
}

/**
 * Rewrites an active set's positions to 0..n-1 in one statement, so no guest
 * is issued a half-written order. There is deliberately no unique index on
 * `(campaign_id, position)`.
 */
async function renumber(campaignId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const cases = sql.join(
    ids.map((id, index) => sql`when ${id} then ${index}::integer`),
    sql` `
  );
  await db.execute(sql`
    update ${offerTemplate} set "position" = case "id" ${cases} else "position" end
    where "campaign_id" = ${campaignId}
  `);
}

/**
 * Adds an offer to an automation's set. The cap counts active offers; the new
 * offer goes one past the highest position in the whole set, retired rows
 * included, so a later restore cannot collide with it.
 */
export async function addAutomationTemplate(
  restaurantId: string,
  campaignId: string,
  values: {
    /** What this automation's offers are called, e.g. "Welcome offer". */
    label: string;
    description: string;
    promoCode: string | null;
    orderingUrl: string | null;
  }
): Promise<OfferSetResult> {
  // This writer inserts rather than updates, so the restaurant/campaign pair
  // is checked outright.
  const [owned] = await db
    .select({ id: campaign.id })
    .from(campaign)
    .where(and(eq(campaign.id, campaignId), eq(campaign.restaurantId, restaurantId)))
    .limit(1);
  if (!owned) return { ok: false, reason: 'missing' };

  const all = await automationTemplates(campaignId, { includeRetired: true });
  const active = all.filter((t) => t.retiredAt === null);
  if (active.length >= MAX_WELCOME_OFFERS) return { ok: false, reason: 'cap' };

  const position = all.reduce((max, t) => Math.max(max, t.position + 1), 0);
  await db.insert(offerTemplate).values({
    restaurantId,
    campaignId,
    position,
    name: `${values.label} ${active.length + 1}`,
    description: values.description,
    promoCode: values.promoCode,
    orderingUrl: values.orderingUrl
  });
  return { ok: true };
}

/**
 * Edits one offer in a set. `promoCode` and `orderingUrl` keep the three-way
 * contract: undefined leaves the column, null clears it (a counter restaurant's
 * form carries no Link field and must not wipe one). Issued offers are
 * untouched: an `offer_item` snapshots its text.
 */
export async function saveAutomationTemplate(
  restaurantId: string,
  campaignId: string,
  templateId: string,
  values: {
    description: string;
    promoCode?: string | null;
    orderingUrl?: string | null;
  }
): Promise<OfferSetResult> {
  const updated = await db
    .update(offerTemplate)
    .set({
      description: values.description,
      ...(values.promoCode === undefined ? {} : { promoCode: values.promoCode }),
      ...(values.orderingUrl === undefined ? {} : { orderingUrl: values.orderingUrl })
    })
    .where(and(eq(offerTemplate.id, templateId), ownedBy(restaurantId, campaignId)))
    .returning({ id: offerTemplate.id });
  return updated.length > 0 ? { ok: true } : { ok: false, reason: 'missing' };
}

/**
 * Moves one active offer up or down its set. An offer already at the end is a
 * success that writes nothing (a stale page, not an error).
 */
export async function moveAutomationTemplate(
  restaurantId: string,
  campaignId: string,
  templateId: string,
  direction: 'up' | 'down'
): Promise<OfferSetResult> {
  const active = await automationTemplates(campaignId);
  const from = active.findIndex((t) => t.id === templateId);
  if (from === -1) return { ok: false, reason: 'missing' };
  // The set was read by campaign alone; this proves the campaign is the restaurant's.
  const [owned] = await db
    .select({ id: offerTemplate.id })
    .from(offerTemplate)
    .where(and(eq(offerTemplate.id, templateId), ownedBy(restaurantId, campaignId)))
    .limit(1);
  if (!owned) return { ok: false, reason: 'missing' };

  const to = direction === 'up' ? from - 1 : from + 1;
  if (to < 0 || to >= active.length) return { ok: true };

  const ids = active.map((t) => t.id);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  await renumber(campaignId, ids);
  return { ok: true };
}

/**
 * Retires one offer: it stops going out and keeps its figures. Never a delete
 * (`offer_item.template_id` is RESTRICT and the per-offer figures group by it).
 * The last active offer is refused: an automation that can issue nothing is a
 * signup page that 500s.
 */
export async function retireAutomationTemplate(
  restaurantId: string,
  campaignId: string,
  templateId: string
): Promise<OfferSetResult> {
  const active = await automationTemplates(campaignId);
  if (!active.some((t) => t.id === templateId)) return { ok: false, reason: 'missing' };
  if (active.length <= 1) return { ok: false, reason: 'last' };

  // The count is inside the statement: neon-http has no transactions, and two
  // read-then-write retires could each stamp one and leave none. The residual
  // window is repaired by `healEmptyAutomation`.
  const retired = await db.execute<{ id: string }>(sql`
    update ${offerTemplate} set "retired_at" = now()
    where "id" = ${templateId}
      and "restaurant_id" = ${restaurantId}
      and "campaign_id" = ${campaignId}
      and "retired_at" is null
      and (
        select count(*) from ${offerTemplate} others
        where others."campaign_id" = ${campaignId} and others."retired_at" is null
      ) > 1
    returning "id"
  `);
  if (retired.rows.length === 0) return { ok: false, reason: 'last' };

  await renumber(
    campaignId,
    active.filter((t) => t.id !== templateId).map((t) => t.id)
  );
  return { ok: true };
}

/** Puts a retired offer back at the end of the set, if there is room. */
export async function restoreAutomationTemplate(
  restaurantId: string,
  campaignId: string,
  templateId: string
): Promise<OfferSetResult> {
  const all = await automationTemplates(campaignId, { includeRetired: true });
  const target = all.find((t) => t.id === templateId);
  if (!target || target.retiredAt === null) return { ok: false, reason: 'missing' };
  if (all.filter((t) => t.retiredAt === null).length >= MAX_WELCOME_OFFERS) {
    return { ok: false, reason: 'cap' };
  }

  const position = all.reduce((max, t) => Math.max(max, t.position + 1), 0);
  const restored = await db
    .update(offerTemplate)
    .set({ retiredAt: null, position })
    .where(and(eq(offerTemplate.id, templateId), ownedBy(restaurantId, campaignId)))
    .returning({ id: offerTemplate.id });
  return restored.length > 0 ? { ok: true } : { ok: false, reason: 'missing' };
}

/**
 * Brings back an automation whose every offer is retired (the residual race in
 * `retireAutomationTemplate`), and does nothing to one that can still issue.
 * The admin settings save calls it on every save. Returns whether it restored
 * anything.
 */
export async function healEmptyAutomation(
  restaurantId: string,
  type: AutomationType
): Promise<boolean> {
  if (await findCampaign(restaurantId, type)) return false;
  const row = await findCampaignRow(restaurantId, type);
  if (!row) return false;
  const all = await automationTemplates(row.id, { includeRetired: true });
  const pick = all.find((t) => t.id === seedTemplateId(row.id)) ?? all[0];
  if (!pick) return false;
  return (await restoreAutomationTemplate(restaurantId, row.id, pick.id)).ok;
}

/** How many gifts have been issued from each of a campaign's offers. */
export async function issuedCounts(campaignId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ templateId: offerItem.templateId, issued: sql<number>`count(*)::int` })
    .from(offerItem)
    .innerJoin(offerTemplate, eq(offerTemplate.id, offerItem.templateId))
    .where(eq(offerTemplate.campaignId, campaignId))
    .groupBy(offerItem.templateId);
  return new Map(rows.map((r) => [r.templateId, r.issued]));
}

/** The stages the hourly sequence sends about an offer. Each is one row per offer per channel. */
export type ScheduledKind = 'reminder' | 'review-request' | 'referral-invite';

export interface MessageRecord {
  channel: 'email' | 'sms';
  /** Which message in the campaign's sequence; see `message.kind`. */
  kind: 'initial' | ScheduledKind;
  recipient: string;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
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
 * whether or not we managed to write it down.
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

/** A scheduled send about one specific offer. `offerId` is half the claim key. */
export interface MessageClaim {
  channel: 'email' | 'sms';
  kind: ScheduledKind;
  recipient: string;
  restaurantId: string;
  customerId: string;
  campaignId: string;
  offerId: string;
}

/**
 * Takes the right to send by writing the ledger row before the send happens.
 * Returns the row id, or null when this stage was already claimed. Throws on a
 * database error: a claim we could not write is a send we must not make.
 * Any existing row blocks, including a failed one; re-sending a failure is the
 * admin's decision.
 */
export async function claimMessage(claim: MessageClaim): Promise<string | null> {
  const [row] = await db
    .insert(message)
    .values({ ...claim, status: 'pending' })
    // Arbiter predicate, not a filter: it must match `message_scheduled_send_uq`'s.
    .onConflictDoNothing({
      target: [message.offerId, message.kind, message.channel],
      where: sql`kind <> 'initial'`
    })
    .returning({ id: message.id });
  return row?.id ?? null;
}

/**
 * One recipient of one broadcast run. `runId` is the claim: it separates "this
 * run already reached Alice" from "Alice has been reached before". `channel`
 * is part of the key, so a recipient on 'both' holds one row per channel.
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
 * when this run already reached them. Throws on a database error, like `claimMessage`.
 */
export async function claimBroadcastMessage(claim: BroadcastClaim): Promise<string | null> {
  const [row] = await db
    .insert(message)
    .values({ ...claim, status: 'pending' })
    // Arbiter predicate, not a filter: it must imply `message_broadcast_claim_uq`'s.
    .onConflictDoNothing({
      target: [message.runId, message.customerId, message.channel],
      where: sql`run_id is not null`
    })
    .returning({ id: message.id });
  return row?.id ?? null;
}

/**
 * Gives back a claim that was never spent. Only for a send the provider
 * declined on our own limits; a send that failed on its merits must stay in the
 * ledger, or the next tick tries it again forever.
 */
export async function releaseClaim(id: string): Promise<void> {
  try {
    await db.delete(message).where(eq(message.id, id));
  } catch (e) {
    // Leaves a `pending` row the stale sweep settles as failed; throwing would cost the batch.
    console.error(`offers: releasing claim ${id} failed: ${e instanceof Error ? e.message : e}`);
  }
}

/**
 * Settles a claimed row once the provider has answered. Never throws; a stuck
 * 'pending' row is the safer failure. Leaves `attempts` alone: bumping it
 * belongs to whatever retries a failure later.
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
