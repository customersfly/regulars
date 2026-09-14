import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from './db';
import { campaign, message, offerItem, offerTemplate } from './db/schema';
import type { PlannedItem } from './offer-items';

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
 * How many offers one welcome may hand a guest at once.
 *
 * A ceiling rather than a limit anybody asked for: the guest's page draws a
 * ticket per gift and their welcome email a voucher per gift, so a set of
 * fifteen is a page nobody scrolls to the bottom of and a message that reads as
 * spam. Five is comfortably past what a restaurant has thought of and short
 * enough that the page still reads as a handful of gifts.
 *
 * It counts *active* offers, so retiring one makes room. The birthday
 * automation's set is one, enforced by the actions rather than by this.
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
   * Every offer this automation currently issues, in the guest's order.
   *
   * The welcome campaign's set is the one that is really plural — a guest's
   * welcome offer carries one gift per entry (decisions.md §52). Never empty:
   * `findCampaign` reports a campaign whose whole set is retired as absent,
   * because a signup page that could issue nothing is broken rather than
   * switched off.
   */
  offers: AutomationTemplate[];
  /**
   * The **first** offer in the set, flattened.
   *
   * Kept because most readers legitimately want one offer and always did: the
   * birthday automation issues exactly one, the admin restaurant form edits the
   * one it created, and the QR card names one gift. Derived, never stored —
   * `offers[0]` — so there is one answer to "which is the first offer" and
   * nothing to keep in step.
   */
  templateId: string;
  description: string;
  promoCode: string | null;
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

/**
 * One automation's offers, in the order they are issued and shown.
 *
 * Ordered `(position, created_at)` — position is not unique per campaign,
 * deliberately, since a reorder swaps two rows and a unique index would refuse
 * the swap's intermediate state (see the column's comment in db/schema.ts). The
 * tiebreak makes the order stable anyway.
 *
 * Retired offers come last when they are asked for at all, so a caller
 * rendering both groups gets them already separated by `retiredAt`.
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
 *
 * Two queries rather than a join: the campaign row is one row and the templates
 * are several, and a join would hand back the campaign's fifteen columns once
 * per offer for a caller that has to regroup them anyway.
 *
 * A campaign whose every offer is retired reads as **absent**. That is the same
 * answer the missing-template join gave before there was a set, and it is the
 * right one: `requireWelcome` turns it into "this signup page is not fully set
 * up yet" rather than minting an offer with nothing in it.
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
      status: campaign.status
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
    // The offer's rank in the set as it stands, not its stored `position`:
    // positions are rewritten on every reorder and retire, and the item's copy
    // is what keeps the guest's page in the order they were sent.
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
 * The id of an automation's **first** offer, derived from its campaign.
 *
 * A derived key rather than a uuid, and it is what makes `ensureCampaign`
 * race-free without a transaction (neon-http has none) and without an index
 * that would break reordering. Two concurrent provisioning requests — the demo
 * self-heal on two page loads is the real case — insert the same primary key,
 * so one creates the row and the other updates it, which is exactly the old
 * "loser applies its text to the winner's template" outcome with no orphan to
 * delete and no window in which a campaign has two first offers.
 *
 * Only the seed carries a derived id; offers the owner adds later get uuids
 * like everything else. Ids are opaque to every reader.
 */
const seedTemplateId = (campaignId: string, n = 1) => `${campaignId}-offer-${n}`;

/**
 * Makes sure an automation carries a code-defined offer at position `n - 1`,
 * under the same kind of derived id `ensureCampaign` gives the first.
 *
 * For configuration that lives in code and ships a *set* — the demo
 * restaurant, whose walkthrough has to show a guest the choice a restaurant
 * with several welcome offers gives them. Race-free the way the seed is: two
 * concurrent self-heals insert one primary key and one of them updates. It
 * un-retires and re-positions on the conflict path for the same reason the
 * seed does. Call it after `ensureCampaign`, which creates the campaign this
 * hangs off.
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
 * A restaurant's campaign row of one type, **whatever offers it has** —
 * including none active.
 *
 * `findCampaign` reports that state as absent, which is right for anything that
 * wants to issue an offer and wrong for anything that wants to fix it. Exported
 * so the offer-set actions can resolve their campaign here: an owner whose set
 * is somehow all retired has to be able to restore one.
 */
export async function findCampaignRow(restaurantId: string, type: AutomationType) {
  const [row] = await db
    .select({ id: campaign.id, channels: campaign.channels })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .limit(1);
  return row;
}

/**
 * Creates or updates one of a restaurant's automation campaigns and the **first
 * offer** in its set.
 *
 * Shared by the admin form, the provisioning path and the demo self-heal, so
 * there is one definition of "this restaurant can issue offers of this kind".
 * The owner's own edits go through `saveAutomationTemplate` instead, which names
 * the offer being edited — this one always means the first, which is the only
 * offer a caller that knows nothing about the set can mean.
 *
 * Campaign first, then the offer, which is the reverse of the order this used
 * to run in: an automation's offers point *at* their campaign now
 * (`offer_template.campaign_id`), so the campaign has to exist before one can
 * be written. The race that ordering used to handle is handled by
 * `seedTemplateId` instead.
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

  // Only what the caller actually asked to change: `promoCode ?? null` would
  // clear a template's code on every save that doesn't mention it, so
  // undefined leaves it alone and an explicit null clears it.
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
    campaignId = created[0]?.id ?? (await findCampaignRow(restaurantId, type))?.id;
    // Nothing inserted and nothing there to find: the arbiter refused a row
    // that then vanished, which is not a state to guess at.
    if (!campaignId) throw new Error(`offers: could not create the ${type} campaign`);
  } else if (values.channels && values.channels !== existing?.channels) {
    await db.update(campaign).set({ channels: values.channels }).where(eq(campaign.id, campaignId));
  }

  // The set's first offer is what this writes. An automation that already has
  // one keeps every other offer in its set untouched — an admin save must not
  // reach past the field it showed.
  const [first] = await automationTemplates(campaignId);
  if (first) {
    await db.update(offerTemplate).set(templateValues).where(eq(offerTemplate.id, first.id));
    return;
  }

  // No offer it could issue: seed one. `retiredAt` and `position` are written
  // on the conflict path too, so a campaign whose whole set was retired comes
  // back able to send rather than staying silently unable to.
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
 * Why an edit to an automation's offer set was refused.
 *
 * `missing` covers both "no such offer" and "not this restaurant's": every
 * writer below scopes its WHERE by restaurant *and* campaign, so a template id
 * posted from another restaurant's page matches nothing rather than being
 * looked up and then checked.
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
 * Rewrites an active set's positions to 0..n-1, in one statement.
 *
 * One statement because a reorder is one act: half-written positions would show
 * the owner an order nobody chose, and — since the guest's items snapshot the
 * rank they were issued at — could hand two guests signing up a second apart
 * two different orders. There is no unique index on `(campaign_id, position)`
 * precisely so this can pass through the intermediate state a swap needs.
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
 * Adds an offer to an automation's set.
 *
 * The cap counts active offers, so retiring one makes room — see
 * `MAX_WELCOME_OFFERS`. The new offer goes last, at one past the highest
 * position in the whole set including retired rows, so restoring a retired
 * offer later cannot collide with it.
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
  // The one writer here with nothing of the restaurant's to scope by — it
  // inserts rather than updates — so the pair is checked outright. Without it
  // a caller passing one restaurant's id with another's campaign would create
  // a template that campaign then issues to its own guests.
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
    // Admin-facing only, and numbered by where it lands in the set — the guest
    // is shown the description, and the owner's own list is ordered.
    name: `${values.label} ${active.length + 1}`,
    description: values.description,
    promoCode: values.promoCode,
    orderingUrl: values.orderingUrl
  });
  return { ok: true };
}

/**
 * Edits one offer in a set — the owner's own "Save offer".
 *
 * `promoCode` and `orderingUrl` keep `ensureCampaign`'s three-way contract:
 * undefined leaves the column, null clears it. The page renders the Link field
 * only where the restaurant has an online door, so a counter restaurant's save
 * carries no field at all and must not wipe a link set before the mode changed.
 *
 * Offers already issued are untouched, by construction: a guest's gift is an
 * `offer_item` carrying its own snapshot of this text.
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
 * Moves one active offer up or down its set.
 *
 * An offer already at the end it is being moved towards is a success that
 * writes nothing: the button is disabled there, so reaching this is a stale
 * page rather than something to tell the owner off about.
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
  // Scoped like every other writer here: the set was read by campaign, so this
  // is what proves the campaign is this restaurant's.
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
 * Retires one offer: it stops going out to new guests and keeps its figures.
 *
 * Never a delete. `offer_item.template_id` is RESTRICT, so a template a guest
 * was issued cannot be removed anyway — and the per-offer numbers on the
 * automation's page are grouped by it, so removing one would erase the history
 * of everything it ever sent.
 *
 * The last active offer is refused. An automation that can issue nothing is
 * `findCampaign`'s "absent", which turns the signup page into a 500 — an owner
 * tidying their list must not be able to do that from a button.
 */
export async function retireAutomationTemplate(
  restaurantId: string,
  campaignId: string,
  templateId: string
): Promise<OfferSetResult> {
  const active = await automationTemplates(campaignId);
  if (!active.some((t) => t.id === templateId)) return { ok: false, reason: 'missing' };
  if (active.length <= 1) return { ok: false, reason: 'last' };

  // The count is inside the statement, not only in the check above: a
  // read-then-write would let two retires issued a moment apart each see two
  // active offers and each stamp one, leaving the automation with none — and
  // an automation that can issue nothing is a signup page that 500s. neon-http
  // has no transactions, so this is as tight as it gets: the residual window is
  // two statements whose snapshots both open before either commits, rather than
  // two page loads. If it ever does happen, `healEmptyAutomation` is the way
  // back: the admin settings save calls it, and it restores the set's first
  // offer (decisions.md §54).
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

  // Close the gap it left, so the remaining offers keep 0..n-1.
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
 * Brings back an automation whose every offer is retired, and does nothing to
 * one that can still issue.
 *
 * That state is the residual race `retireAutomationTemplate` names, and it is
 * worse than it looks: `findCampaign` reports the campaign as absent, so the
 * signup page 500s and the owner's automation page 404s before its Restore
 * button can render. So the admin settings save calls this on every save, the
 * one repair that needs no offer text of its own (decisions.md §54). It
 * restores the seed offer when there is one, else the set's first by position,
 * through `restoreAutomationTemplate` so the restore rules hold.
 *
 * Returns whether it restored anything.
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

/**
 * How many gifts have been issued from each of a campaign's offers.
 *
 * Read before a retire is offered without confirmation and by the specs; the
 * per-offer *figures* the owner sees come from `campaign-stats.ts`, which needs
 * the click and redemption counts too.
 */
export async function issuedCounts(campaignId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ templateId: offerItem.templateId, issued: sql<number>`count(*)::int` })
    .from(offerItem)
    .innerJoin(offerTemplate, eq(offerTemplate.id, offerItem.templateId))
    .where(eq(offerTemplate.campaignId, campaignId))
    .groupBy(offerItem.templateId);
  return new Map(rows.map((r) => [r.templateId, r.issued]));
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
