import { and, asc, eq, isNull, sql, type SQLWrapper } from 'drizzle-orm';
import { db } from './db';
import { campaign, offerTemplate } from './db/schema';
import type { PlannedItem } from './offer-items';
import { REFERRAL_DEFAULTS } from './referrals';

/**
 * The automations a restaurant permanently owns, one campaign row each, and the
 * set of offers each one issues. Everything is addressed by restaurant and
 * type, never by a campaign id from a form, so a writer cannot reach another
 * restaurant's set. Each type needs its own partial unique index on
 * `campaign (restaurant_id) where type = '…'`: that is the arbiter
 * `upsertAutomation`'s ON CONFLICT infers, and without it the upsert throws 42P10.
 */
export const AUTOMATION_TYPES = ['welcome', 'birthday', 'referral'] as const;

export type AutomationType = (typeof AUTOMATION_TYPES)[number];

export interface AutomationPolicy {
  /** The campaign's name when it is created. */
  name: string;
  /** The state a campaign is born in. `upsertAutomation` never rewrites it. */
  statusOnCreate: 'active' | 'draft';
  /** How many active offers the set may hold. A single-offer automation issues its first. */
  maxOffers: number;
  /** Whether the owner may switch it off. */
  canSwitchOff: boolean;
}

/** Each automation type's rules, in one place. */
export const AUTOMATION_POLICY: Record<AutomationType, AutomationPolicy> = {
  // Switched off, a welcome would take signups and silently give nothing back.
  welcome: { name: 'Welcome offer', statusOnCreate: 'active', maxOffers: 5, canSwitchOff: false },
  birthday: { name: 'Birthday offer', statusOnCreate: 'active', maxOffers: 1, canSwitchOff: true },
  // Ready but off: the restaurant has to honour the reward, so it is switched on
  // with each one, never for them.
  referral: { name: 'Refer a friend', statusOnCreate: 'draft', maxOffers: 1, canSwitchOff: true }
};

/** How many offers one welcome may hand a guest at once. */
export const MAX_WELCOME_OFFERS = AUTOMATION_POLICY.welcome.maxOffers;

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

/** An automation's campaign row, whatever state its offer set is in. */
export interface AutomationRow {
  campaignId: string;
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

/** An automation that can issue: its row and the offers it sends. */
export interface AutomationCampaign extends AutomationRow {
  /** Every offer this automation currently issues, in the guest's order. Never empty. */
  offers: AutomationTemplate[];
  /** The first offer in the set, flattened. Derived from `offers[0]`, never stored. */
  templateId: string;
  description: string;
  promoCode: string | null;
  orderingUrl: string | null;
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
      opts.includeRetired
        ? eq(offerTemplate.campaignId, campaignId)
        : and(eq(offerTemplate.campaignId, campaignId), isNull(offerTemplate.retiredAt))
    )
    .orderBy(
      sql`${offerTemplate.retiredAt} is not null`,
      asc(offerTemplate.position),
      asc(offerTemplate.createdAt)
    );
}

/**
 * A restaurant's campaign of one automation type, whatever offers it has,
 * including none active. For the actions that edit or repair it.
 */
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

/**
 * A restaurant's automation of one type, if it can issue. A campaign whose
 * every offer is retired reads as absent: the signup page turns that into "not
 * set up yet" rather than minting an empty offer, and `repairAutomations`
 * brings it back.
 */
export async function findAutomation(
  restaurantId: string,
  type: AutomationType
): Promise<AutomationCampaign | undefined> {
  const row = await automationRow(restaurantId, type);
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

/**
 * The id of an automation's first offer, derived from its campaign. A derived
 * key is what makes `upsertAutomation` race-free without a transaction
 * (neon-http has none): two concurrent inserts hit the same primary key and
 * one updates. Only seeded offers carry a derived id; offers added later get uuids.
 */
const seedTemplateId = (campaignId: string, n = 1) => `${campaignId}-offer-${n}`;

/** What an automation's first offer says, for code that provisions it. */
export interface SeedOffer {
  name?: string;
  description: string;
  /** Undefined leaves the column alone, null clears it. */
  promoCode?: string | null;
  /** The same three-way contract as `promoCode`. */
  orderingUrl?: string | null;
}

/**
 * Creates one of a restaurant's automations, or updates the first offer of the
 * one it has. For provisioning, repair and the demo's code-defined config; the
 * owner's own edits go through the offer-set writers below. It never writes
 * `status` on an existing row, and `channels` only when asked.
 */
export async function upsertAutomation(
  restaurantId: string,
  type: AutomationType,
  values: SeedOffer & { channels?: string; statusOnCreate?: 'active' | 'draft' }
): Promise<void> {
  const policy = AUTOMATION_POLICY[type];
  const name = values.name ?? policy.name;

  const templateValues = {
    name,
    description: values.description,
    ...(values.promoCode === undefined ? {} : { promoCode: values.promoCode }),
    ...(values.orderingUrl === undefined ? {} : { orderingUrl: values.orderingUrl })
  };

  const existing = await automationRow(restaurantId, type);
  let campaignId = existing?.campaignId;

  if (!campaignId) {
    const created = await db
      .insert(campaign)
      .values({
        restaurantId,
        type,
        name,
        channels: values.channels ?? 'both',
        status: values.statusOnCreate ?? policy.statusOnCreate
      })
      // `where` is the arbiter predicate: it must match the partial unique
      // index's own or Postgres cannot tell which index to infer.
      .onConflictDoNothing({ target: [campaign.restaurantId], where: sql`type = ${type}` })
      .returning({ id: campaign.id });
    campaignId = created[0]?.id ?? (await automationRow(restaurantId, type))?.campaignId;
    if (!campaignId) throw new Error(`automations: could not create the ${type} campaign`);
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

/**
 * Makes sure an automation carries a code-defined offer at position `n - 1`,
 * under a derived id like its first. For configuration that lives in code and
 * ships a set (the demo restaurant). Call it after `upsertAutomation`.
 */
export async function upsertSeedOffer(
  restaurantId: string,
  type: AutomationType,
  n: number,
  values: SeedOffer & { name: string }
): Promise<void> {
  const row = await automationRow(restaurantId, type);
  if (!row) throw new Error(`automations: there is no ${type} campaign to add an offer to`);
  const set = {
    name: values.name,
    description: values.description,
    promoCode: values.promoCode ?? null,
    orderingUrl: values.orderingUrl ?? null,
    position: n - 1,
    retiredAt: null
  };
  await db
    .insert(offerTemplate)
    .values({
      id: seedTemplateId(row.campaignId, n),
      restaurantId,
      campaignId: row.campaignId,
      ...set
    })
    .onConflictDoUpdate({ target: offerTemplate.id, set });
}

/**
 * Every automation a new restaurant starts with. The welcome is the one that
 * matters, and a failure there throws: a restaurant without one 500s its
 * signup page. The birthday opens on the welcome's text without its promo
 * code; the referral programme is born off with its default reward. Either of
 * those failing is logged and left to `repairAutomations`.
 */
export async function provisionAutomations(
  restaurantId: string,
  welcome: { description: string; promoCode: string | null }
): Promise<void> {
  await upsertAutomation(restaurantId, 'welcome', welcome);
  await attempt(restaurantId, 'birthday', () =>
    upsertAutomation(restaurantId, 'birthday', { description: welcome.description })
  );
  await attempt(restaurantId, 'referral', () =>
    upsertAutomation(restaurantId, 'referral', { description: REFERRAL_DEFAULTS.description })
  );
}

/**
 * Puts back what a restaurant should have and does not: a welcome whose every
 * offer was retired (the residual race in `retireOffer`), a birthday campaign
 * for a restaurant provisioned before it existed or whose creation failed, and
 * the referral programme the same way. Never touches what exists: an owner's
 * wording is theirs, and a programme with its reward retired is their doing. A
 * repaired birthday is created switched off, since switching it on is the
 * owner's own click. Run on every admin settings save; never throws.
 */
export async function repairAutomations(restaurantId: string): Promise<void> {
  await attempt(restaurantId, 'welcome', async () => {
    if (await restoreEmptySet(restaurantId, 'welcome')) {
      console.warn(
        `automations: restored a welcome offer for ${restaurantId}, which had none active`
      );
    }
  });
  await attempt(restaurantId, 'birthday', async () => {
    const welcome = await findAutomation(restaurantId, 'welcome');
    if (welcome && !(await automationRow(restaurantId, 'birthday'))) {
      await upsertAutomation(restaurantId, 'birthday', {
        description: welcome.description,
        statusOnCreate: 'draft'
      });
    }
  });
  await attempt(restaurantId, 'referral', async () => {
    if (!(await automationRow(restaurantId, 'referral'))) {
      await upsertAutomation(restaurantId, 'referral', {
        description: REFERRAL_DEFAULTS.description
      });
    }
  });
}

/** Runs one automation's provisioning or repair, logging instead of throwing. */
async function attempt(restaurantId: string, type: AutomationType, run: () => Promise<void>) {
  try {
    await run();
  } catch (e) {
    console.error(
      `automations: ${type} for ${restaurantId} failed: ${e instanceof Error ? e.message : e}`
    );
  }
}

/** Restores the seeded (else first) offer of a set with none active. True when it did. */
async function restoreEmptySet(restaurantId: string, type: AutomationType): Promise<boolean> {
  if (await findAutomation(restaurantId, type)) return false;
  const row = await automationRow(restaurantId, type);
  if (!row) return false;
  const all = await automationTemplates(row.campaignId, { includeRetired: true });
  const pick = all.find((t) => t.id === seedTemplateId(row.campaignId)) ?? all[0];
  if (!pick) return false;
  return (await restoreOffer(restaurantId, type, pick.id)).ok;
}

/**
 * Why an edit to an automation's offer set was refused. `no-campaign`: the
 * restaurant has no such automation. `missing`: no such offer in its set.
 * `cap`: the set is full (a single-offer automation is always full).
 * `last`: it would leave the automation nothing to issue.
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

/** The next position past every offer in the set, retired included, so a restore cannot collide. */
const nextPosition = (all: AutomationTemplate[]) =>
  all.reduce((max, t) => Math.max(max, t.position + 1), 0);

/** The values an offer carries; see `SeedOffer` for the three-way contract. */
export interface OfferValues {
  description: string;
  promoCode?: string | null;
  orderingUrl?: string | null;
}

/** Adds an offer to an automation's set, up to its policy's size. */
export async function addOffer(
  restaurantId: string,
  type: AutomationType,
  values: OfferValues
): Promise<OfferSetResult> {
  const row = await automationRow(restaurantId, type);
  if (!row) return refused('no-campaign');

  const all = await automationTemplates(row.campaignId, { includeRetired: true });
  const active = all.filter((t) => t.retiredAt === null);
  if (active.length >= AUTOMATION_POLICY[type].maxOffers) return refused('cap');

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

/**
 * Edits one offer in a set. A counter restaurant's form carries no Link field
 * and must not wipe one, hence the three-way contract. Issued offers are
 * untouched: an `offer_item` snapshots its text.
 */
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
      ...(values.promoCode === undefined ? {} : { promoCode: values.promoCode }),
      ...(values.orderingUrl === undefined ? {} : { orderingUrl: values.orderingUrl })
    })
    .where(and(eq(offerTemplate.id, templateId), ownedBy(restaurantId, row.campaignId)))
    .returning({ id: offerTemplate.id });
  return updated.length > 0 ? { ok: true } : refused('missing');
}

/**
 * Moves one active offer up or down its set. An offer already at the end is a
 * success that writes nothing (a stale page, not an error).
 */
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
 * (`offer_item.template_id` is RESTRICT and the per-offer figures group by it).
 * The last active offer is refused: an automation that can issue nothing is a
 * signup page that 500s.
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

  // The count is inside the statement: neon-http has no transactions, and two
  // read-then-write retires could each stamp one and leave none. The residual
  // window is repaired by `repairAutomations`.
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
  // Room first: a full set refuses whatever is named, and a single-offer
  // automation is always full.
  if (all.filter((t) => t.retiredAt === null).length >= AUTOMATION_POLICY[type].maxOffers) {
    return refused('cap');
  }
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

/**
 * Turns an automation on or off. The new state is derived from the stored row,
 * never posted, so a stale page cannot flip it the wrong way.
 */
export async function switchAutomation(
  restaurantId: string,
  type: AutomationType
): Promise<SwitchResult> {
  if (!AUTOMATION_POLICY[type].canSwitchOff) return { ok: false, reason: 'always-on' };
  const row = await automationRow(restaurantId, type);
  if (!row) return { ok: false, reason: 'no-campaign' };
  const status = row.status === 'active' ? 'draft' : 'active';
  await db.update(campaign).set({ status }).where(eq(campaign.id, row.campaignId));
  return { ok: true, active: status === 'active' };
}

/** Which of an automation's messages a text switch is for: its own, or a follow-up stage's. */
export type TextSwitch = 'channels' | 'reminderChannels' | 'reviewChannels';

export type TextSwitchResult =
  { ok: true; texts: boolean } | { ok: false; reason: 'no-campaign' | 'text-only' };

/**
 * Flips one of an automation's texts on or off, by moving the named column
 * between 'email' and 'both'. Never creates a row: provisioning does, and
 * repair heals.
 */
export async function switchTexts(
  restaurantId: string,
  type: AutomationType,
  column: TextSwitch
): Promise<TextSwitchResult> {
  const row = await automationRow(restaurantId, type);
  if (!row) return { ok: false, reason: 'no-campaign' };

  // From 'sms' (text-only, which no UI writes) turning texts off would leave no
  // channel at all, so the flip is refused, and out loud: an unchanged value
  // reads as success to the caller.
  const current = row[column];
  if (current === 'sms') return { ok: false, reason: 'text-only' };

  const next = current === 'both' ? 'email' : 'both';
  await db
    .update(campaign)
    .set({ [column]: next })
    .where(eq(campaign.id, row.campaignId));
  return { ok: true, texts: next === 'both' };
}

/**
 * The first active offer of a campaign's set, as a correlated subquery: what a
 * single-offer automation (a birthday, the referral reward) issues, in the
 * order the owner's page lists them. `campaignId` is any SQL naming the
 * campaign. Inside a raw subquery drizzle renders a plain column unqualified,
 * where it would resolve against the offer table; pass an aliased column or a
 * literal such as sql`"message"."campaign_id"`.
 */
function firstActive(campaignId: SQLWrapper, column: 'id' | 'description') {
  return sql<string | null>`(select t.${sql.raw(`"${column}"`)} from ${offerTemplate} t
    where t."campaign_id" = ${campaignId} and t."retired_at" is null
    order by t."position", t."created_at" limit 1)`;
}

export const firstActiveOfferId = (campaignId: SQLWrapper) => firstActive(campaignId, 'id');

/** The referral programme's reward as it reads today, for instance. */
export const firstActiveOfferText = (campaignId: SQLWrapper) =>
  firstActive(campaignId, 'description');
