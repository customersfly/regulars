import { error } from '@sveltejs/kit';
import { and, asc, eq, isNull, notInArray, sql, type SQLWrapper } from 'drizzle-orm';
import { alias, type AnyPgColumn } from 'drizzle-orm/pg-core';
import * as v from 'valibot';
import { segments, sendsSms } from '#lib/sms.js';
import { db } from './db';
import { campaign, offerTemplate } from './db/schema';
import { compose, type Message, type Recipient, type Sender } from './messages';
import type { PlannedItem } from './offer-items';
import { REFERRAL_DEFAULTS } from './referrals';
import { parseOfferLink, parsePromoCode, text, trimmed } from './validation';

/**
 * The automations a restaurant permanently owns, one campaign row each, and the
 * set of offers each one issues. Every writer is addressed by restaurant and
 * type, never by a campaign id from a form, so it cannot reach another
 * restaurant's set.
 */
export const AUTOMATION_TYPES = ['welcome', 'birthday', 'referral'] as const;

export type AutomationType = (typeof AUTOMATION_TYPES)[number];

/** A page's `[type]`, validated rather than cast: it reaches a `campaign.type` comparison. */
export function automationTypeOf(segment: string | undefined): AutomationType {
  const found = AUTOMATION_TYPES.find((t) => t === segment);
  if (!found) error(404, 'There is no automation of that kind.');
  return found;
}

/** An offer's fields as a form posts them, for `offerFromForm`. */
export const OFFER_FIELDS = {
  description: text,
  promoCode: text,
  // Left out, not emptied, by a form without a Link field (an in-store restaurant's).
  orderingUrl: v.optional(trimmed)
};

export interface AutomationPolicy {
  /** The campaign's name when it is created. */
  name: string;
  /** The state a campaign is born in with its restaurant; one filled in later is born off. */
  statusOnCreate: 'active' | 'draft';
  /** How many active offers the set may hold. A single-offer automation issues its first. */
  maxOffers: number;
  canSwitchOff: boolean;
}

export const AUTOMATION_POLICY: Record<AutomationType, AutomationPolicy> = {
  // Switched off, a welcome would take signups and silently give nothing back.
  welcome: { name: 'Welcome offer', statusOnCreate: 'active', maxOffers: 5, canSwitchOff: false },
  birthday: { name: 'Birthday offer', statusOnCreate: 'active', maxOffers: 1, canSwitchOff: true },
  // Ready but off: the restaurant has to honour the reward, so it is switched on
  // with each one, never for them.
  referral: { name: 'Refer a friend', statusOnCreate: 'draft', maxOffers: 1, canSwitchOff: true }
};

/** One offer in an automation's set. */
export interface AutomationTemplate {
  id: string;
  position: number;
  /** Admin-facing label, never shown to guests. */
  name: string;
  description: string;
  promoCode: string | null;
  /** This offer's own online destination; null means the restaurant's ordering page. */
  orderingUrl: string | null;
  retiredAt: Date | null;
}

export interface AutomationRow {
  campaignId: string;
  channels: string;
  /** The follow-up stages' channels, selected for every type (stages.ts decides which send). */
  reminderChannels: string;
  reviewChannels: string;
  /** 'active' while it is sending; switched off is 'draft'. */
  status: string;
  /** Referral only. Null reads as the default. */
  rewardCap: number | null;
}

/** An automation that can issue: its row and its active offers, in order. Never empty. */
export interface AutomationCampaign extends AutomationRow {
  offers: AutomationTemplate[];
}

/**
 * The order of a set, the one definition: active first, then position, then
 * age. Position is not unique per campaign (a swap passes through a tie).
 */
const setOrder = (t: { retiredAt: AnyPgColumn; position: AnyPgColumn; createdAt: AnyPgColumn }) => [
  sql`${t.retiredAt} is not null`,
  asc(t.position),
  asc(t.createdAt)
];

export async function automationTemplates(
  campaignId: string,
  opts: { includeRetired?: boolean } = {}
): Promise<AutomationTemplate[]> {
  return db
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
      and(
        eq(offerTemplate.campaignId, campaignId),
        opts.includeRetired ? undefined : isNull(offerTemplate.retiredAt)
      )
    )
    .orderBy(...setOrder(offerTemplate));
}

/** A restaurant's campaign of one type, whatever state its offer set is in. */
export async function automationRow(
  restaurantId: string,
  type: AutomationType
): Promise<AutomationRow | undefined> {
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
  return row;
}

/** What the owner's page and its forms say when `findAutomation` finds nothing. */
export const notSetUp = (type: AutomationType) =>
  `This restaurant has no ${type} offer set up yet.`;

/**
 * A restaurant's automation of one type, if it can issue. One whose every offer
 * is retired reads as absent: the signup page says "not set up yet" rather than
 * minting an empty offer, and `ensureAutomations` brings a welcome back.
 */
export async function findAutomation(
  restaurantId: string,
  type: AutomationType
): Promise<AutomationCampaign | undefined> {
  const row = await automationRow(restaurantId, type);
  if (!row) return undefined;
  const offers = await automationTemplates(row.campaignId);
  return offers.length > 0 ? { ...row, offers } : undefined;
}

/** Every gift a guest signing up now would be handed, in order. */
export function plannedItemsFor(offers: AutomationTemplate[]): PlannedItem[] {
  return offers.map((o, index) => ({
    templateId: o.id,
    // The rank as the set stands; the stored position has gaps after a retire.
    position: index,
    description: o.description,
    promoCode: o.promoCode,
    orderingUrl: o.orderingUrl
  }));
}

/**
 * What an offer says. For `promoCode` and `orderingUrl`, undefined leaves the
 * column alone on an update (drizzle's `set` skips it) and null clears it.
 */
export interface OfferValues {
  description: string;
  promoCode?: string | null;
  orderingUrl?: string | null;
}

/** An offer's fields as a form posts them, trimmed. */
export interface OfferInput {
  description: string;
  promoCode: string;
  /** Absent when the form never carried a Link field. */
  orderingUrl?: string;
}

/**
 * An offer's fields from a posted form. No Link field at all means "leave it":
 * a restaurant without an online door is never shown one. Empty means "back to
 * the ordering site".
 */
export function offerFromForm(input: OfferInput): { values: OfferValues } | { message: string } {
  const { description } = input;
  const promo = parsePromoCode(input.promoCode);
  const link =
    input.orderingUrl === undefined
      ? { url: undefined, message: null }
      : parseOfferLink(input.orderingUrl);
  if (!description) return { message: 'Please describe the offer.' };
  if (promo.message) return { message: promo.message };
  if (link.message) return { message: link.message };
  return { values: { description, promoCode: promo.code, orderingUrl: link.url } };
}

/**
 * The id of a seeded offer, derived from its campaign so code-defined offers
 * (the demo's) are rewritten in place on every deploy. Offers added later get uuids.
 */
const seedOfferId = (campaignId: string, n = 1) => `${campaignId}-offer-${n}`;

/**
 * Creates whichever automations a restaurant lacks, and brings back a welcome
 * whose every offer was retired (the residual race in `retireOffer`). Never
 * touches what exists: an owner's wording and switches are theirs.
 *
 * With the welcome's text it is creating the restaurant, and each automation
 * starts in its policy's state; the birthday opens on the welcome's words
 * without its code. Without, it is the admin settings save filling gaps, and
 * whatever it fills in starts switched off: switching on is the owner's click.
 */
export async function ensureAutomations(
  restaurantId: string,
  welcome?: { description: string; promoCode: string | null }
): Promise<void> {
  const creating = welcome !== undefined;
  const status = (type: AutomationType) =>
    creating ? AUTOMATION_POLICY[type].statusOnCreate : 'draft';

  if (welcome) {
    await createAutomation(restaurantId, 'welcome', status('welcome'), welcome);
  } else {
    await restoreRetiredWelcome(restaurantId);
    welcome = (await findAutomation(restaurantId, 'welcome'))?.offers[0];
  }
  if (welcome) {
    await createAutomation(restaurantId, 'birthday', status('birthday'), {
      description: welcome.description
    });
  }
  await createAutomation(restaurantId, 'referral', status('referral'), {
    description: REFERRAL_DEFAULTS.description
  });
}

/**
 * One automation and its first offer, in one statement, or nothing when the
 * restaurant has one. The conflict is targetless: each type's partial unique
 * index refuses a second row, and then `created` is empty and so is the insert.
 */
async function createAutomation(
  restaurantId: string,
  type: AutomationType,
  status: 'active' | 'draft',
  offer: { description: string; promoCode?: string | null }
) {
  const { name } = AUTOMATION_POLICY[type];
  const campaignId = crypto.randomUUID();
  const created = db
    .$with('created')
    .as(
      db
        .insert(campaign)
        .values({ id: campaignId, restaurantId, type, name, channels: 'both', status })
        .onConflictDoNothing()
        .returning({ id: campaign.id })
    );
  await db
    .with(created)
    .insert(offerTemplate)
    .select(
      // Drizzle wants every column, in the table's order.
      db
        .select({
          id: sql<string>`${seedOfferId(campaignId)}`.as('id'),
          restaurantId: sql<string>`${restaurantId}`.as('restaurant_id'),
          campaignId: created.id,
          position: sql<number>`0`.as('position'),
          retiredAt: sql<Date | null>`null`.as('retired_at'),
          name: sql<string>`${name}`.as('name'),
          description: sql<string>`${offer.description}`.as('description'),
          promoCode: sql<string | null>`${offer.promoCode ?? null}`.as('promo_code'),
          orderingUrl: sql<string | null>`null`.as('ordering_url'),
          createdAt: sql<Date>`now()`.as('created_at')
        })
        .from(created)
    );
}

async function restoreRetiredWelcome(restaurantId: string) {
  const row = await automationRow(restaurantId, 'welcome');
  if (!row) return;
  const all = await automationTemplates(row.campaignId, { includeRetired: true });
  if (all.length === 0 || all.some((t) => t.retiredAt === null)) return;
  const pick = all.find((t) => t.id === seedOfferId(row.campaignId)) ?? all[0];
  await restoreOffer(restaurantId, 'welcome', pick.id);
  console.warn(`automations: restored a welcome offer for ${restaurantId}, which had none active`);
}

/**
 * Makes an automation's set exactly these code-defined offers, under derived
 * ids, so a reworded deploy reaches the rows it wrote before. Any other active
 * offer is retired, which also clears a set first written under older ids. For
 * the demo restaurant, whose copy lives in code. Call it after `ensureAutomations`.
 */
export async function writeSeedOffers(
  restaurantId: string,
  type: AutomationType,
  offers: OfferValues[]
): Promise<void> {
  const row = await automationRow(restaurantId, type);
  if (!row) throw new Error(`automations: there is no ${type} campaign to seed`);
  const { name } = AUTOMATION_POLICY[type];
  await db
    .insert(offerTemplate)
    .values(
      offers.map((o, i) => ({
        id: seedOfferId(row.campaignId, i + 1),
        restaurantId,
        campaignId: row.campaignId,
        position: i,
        name: i === 0 ? name : `${name} ${i + 1}`,
        description: o.description,
        promoCode: o.promoCode ?? null,
        orderingUrl: o.orderingUrl ?? null
      }))
    )
    .onConflictDoUpdate({
      target: offerTemplate.id,
      set: {
        description: sql`excluded.description`,
        promoCode: sql`excluded.promo_code`,
        orderingUrl: sql`excluded.ordering_url`,
        position: sql`excluded.position`,
        retiredAt: null
      }
    });
  const kept = offers.map((_, i) => seedOfferId(row.campaignId, i + 1));
  await db
    .update(offerTemplate)
    .set({ retiredAt: new Date() })
    .where(
      and(
        eq(offerTemplate.campaignId, row.campaignId),
        isNull(offerTemplate.retiredAt),
        notInArray(offerTemplate.id, kept)
      )
    );
}

/**
 * Why an edit to an offer set was refused. `cap`: the set is full (a
 * single-offer automation always is). `last`: it would leave nothing to issue.
 */
export type OfferSetFailure = 'no-campaign' | 'missing' | 'cap' | 'last';

export type OfferSetResult = { ok: true } | { ok: false; reason: OfferSetFailure };

const refused = (reason: OfferSetFailure): OfferSetResult => ({ ok: false, reason });

/** This campaign's offers, active and retired, scoped to its restaurant. */
function ownedBy(restaurantId: string, campaignId: string) {
  return and(
    eq(offerTemplate.restaurantId, restaurantId),
    eq(offerTemplate.campaignId, campaignId)
  );
}

/** Rewrites an active set's positions to 0..n-1 in one statement, so no guest sees half an order. */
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

export const hasRoom = (type: AutomationType, active: number) =>
  active < AUTOMATION_POLICY[type].maxOffers;

/** Past every offer in the set, retired included, so a restore cannot collide. */
const nextPosition = (all: AutomationTemplate[]) =>
  all.reduce((max, t) => Math.max(max, t.position + 1), 0);

export async function addOffer(
  restaurantId: string,
  type: AutomationType,
  values: OfferValues
): Promise<OfferSetResult> {
  const row = await automationRow(restaurantId, type);
  if (!row) return refused('no-campaign');

  const all = await automationTemplates(row.campaignId, { includeRetired: true });
  const active = all.filter((t) => t.retiredAt === null);
  if (!hasRoom(type, active.length)) return refused('cap');

  await db.insert(offerTemplate).values({
    restaurantId,
    campaignId: row.campaignId,
    position: nextPosition(all),
    name: `${AUTOMATION_POLICY[type].name} ${active.length + 1}`,
    description: values.description,
    promoCode: values.promoCode ?? null,
    orderingUrl: values.orderingUrl ?? null
  });
  return { ok: true };
}

/** Edits one offer. Issued offers are untouched: an `offer_item` snapshots its text. */
export async function saveOffer(
  restaurantId: string,
  type: AutomationType,
  templateId: string,
  values: OfferValues
): Promise<OfferSetResult> {
  const row = await automationRow(restaurantId, type);
  if (!row) return refused('no-campaign');
  const updated = await db
    .update(offerTemplate)
    .set({
      description: values.description,
      promoCode: values.promoCode,
      orderingUrl: values.orderingUrl
    })
    .where(and(eq(offerTemplate.id, templateId), ownedBy(restaurantId, row.campaignId)))
    .returning({ id: offerTemplate.id });
  return updated.length > 0 ? { ok: true } : refused('missing');
}

/** Moves one active offer up or down. Already at the end is a success that writes nothing. */
export async function moveOffer(
  restaurantId: string,
  type: AutomationType,
  templateId: string,
  direction: 'up' | 'down'
): Promise<OfferSetResult> {
  const row = await automationRow(restaurantId, type);
  if (!row) return refused('no-campaign');
  const active = await automationTemplates(row.campaignId);
  const from = active.findIndex((t) => t.id === templateId);
  if (from === -1) return refused('missing');

  const to = direction === 'up' ? from - 1 : from + 1;
  if (to < 0 || to >= active.length) return { ok: true };

  const ids = active.map((t) => t.id);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  await renumber(row.campaignId, ids);
  return { ok: true };
}

/**
 * Retires one offer: it stops going out and keeps its figures. Never a delete
 * (`offer_item.template_id` is RESTRICT). The last active offer is refused.
 */
export async function retireOffer(
  restaurantId: string,
  type: AutomationType,
  templateId: string
): Promise<OfferSetResult> {
  const row = await automationRow(restaurantId, type);
  if (!row) return refused('no-campaign');
  const { campaignId } = row;
  const active = await automationTemplates(campaignId);
  if (!active.some((t) => t.id === templateId)) return refused('missing');
  if (active.length <= 1) return refused('last');

  // The count is inside the statement (no transactions on neon-http), so two
  // retires cannot each leave the other the last. `ensureAutomations` repairs
  // what slips through.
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
  if (retired.rows.length === 0) return refused('last');

  await renumber(
    campaignId,
    active.filter((t) => t.id !== templateId).map((t) => t.id)
  );
  return { ok: true };
}

/** Puts a retired offer back at the end of the set, if its policy has room. */
export async function restoreOffer(
  restaurantId: string,
  type: AutomationType,
  templateId: string
): Promise<OfferSetResult> {
  const row = await automationRow(restaurantId, type);
  if (!row) return refused('no-campaign');
  const all = await automationTemplates(row.campaignId, { includeRetired: true });
  if (!hasRoom(type, all.filter((t) => t.retiredAt === null).length)) return refused('cap');
  const target = all.find((t) => t.id === templateId);
  if (!target || target.retiredAt === null) return refused('missing');

  const restored = await db
    .update(offerTemplate)
    .set({ retiredAt: null, position: nextPosition(all) })
    .where(and(eq(offerTemplate.id, templateId), ownedBy(restaurantId, row.campaignId)))
    .returning({ id: offerTemplate.id });
  return restored.length > 0 ? { ok: true } : refused('missing');
}

export type SwitchResult =
  { ok: true; active: boolean } | { ok: false; reason: 'no-campaign' | 'always-on' };

/** Turns an automation on or off: the state asked for, so a stale page cannot flip it wrongly. */
export async function switchAutomation(
  restaurantId: string,
  type: AutomationType,
  on: boolean
): Promise<SwitchResult> {
  if (!AUTOMATION_POLICY[type].canSwitchOff) return { ok: false, reason: 'always-on' };
  const row = await automationRow(restaurantId, type);
  if (!row) return { ok: false, reason: 'no-campaign' };
  const status = on ? 'active' : 'draft';
  await db.update(campaign).set({ status }).where(eq(campaign.id, row.campaignId));
  return { ok: true, active: on };
}

/** Which of an automation's messages a text switch is for: its own, or a follow-up stage's. */
export type TextSwitch = 'channels' | 'reminderChannels' | 'reviewChannels';

export type TextSwitchResult =
  { ok: true; texts: boolean } | { ok: false; reason: 'no-campaign' | 'text-only' };

/** Turns one of an automation's texts on or off by moving the column between 'email' and 'both'. */
export async function switchTexts(
  restaurantId: string,
  type: AutomationType,
  column: TextSwitch,
  on: boolean
): Promise<TextSwitchResult> {
  const row = await automationRow(restaurantId, type);
  if (!row) return { ok: false, reason: 'no-campaign' };

  // Already as asked: a stale page, or a second tab. Nothing to write.
  const current = row[column];
  if (sendsSms(current) === on) return { ok: true, texts: on };

  // From 'sms' (which no UI writes) turning texts off would leave no channel,
  // so it is refused out loud rather than read back as a success.
  if (current === 'sms') return { ok: false, reason: 'text-only' };

  await db
    .update(campaign)
    .set({ [column]: on ? 'both' : 'email' })
    .where(eq(campaign.id, row.campaignId));
  return { ok: true, texts: on };
}

const first = alias(offerTemplate, 'first_offer');

/**
 * A column of a campaign's first active offer, as a correlated subquery: what a
 * single-offer automation (a birthday, the referral reward) issues. Pass the
 * outer campaign id qualified, e.g. `campaign.id` or sql`"message"."campaign_id"`.
 */
function firstActive(campaignId: SQLWrapper, column: 'id' | 'description') {
  const query = db
    .select({ value: first[column] })
    .from(first)
    .where(and(eq(first.campaignId, campaignId), isNull(first.retiredAt)))
    .orderBy(...setOrder(first))
    .limit(1);
  return sql<string | null>`(${query})`;
}

export const firstActiveOfferId = (campaignId: SQLWrapper) => firstActive(campaignId, 'id');

/** The referral programme's reward as it reads today, for instance. */
export const firstActiveOfferText = (campaignId: SQLWrapper) =>
  firstActive(campaignId, 'description');

/** One message as a guest would receive it, composed exactly as the send composes it. */
export interface PreviewMessage {
  email: { subject: string; html: string };
  /** Null when this message's channel is email only. */
  sms: { body: string; segments: number } | null;
}

/** The stand-in guest of every preview. Named, because some messages greet by name. */
export const SAMPLE_GUEST: Recipient = { name: 'Sofia', unsubscribeToken: 'sample' };

export function previewMessage(
  message: Message,
  from: Sender,
  to: Recipient,
  origin: string,
  texts: boolean
): PreviewMessage {
  const composed = compose(message, from, to, origin);
  const { subject, html } = composed.email();
  const sms = texts ? composed.sms() : null;
  return {
    email: { subject, html },
    sms: sms ? { body: sms.body, segments: segments(sms.body) } : null
  };
}
