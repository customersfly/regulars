import { and, asc, desc, eq, exists, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import { isHttpUrl, promoCode, promoCodeProblem } from '#lib/validation.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  campaignRun,
  message,
  offer,
  offerItem,
  offerTemplate,
  type Campaign,
  type CampaignType,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { owedCount, runCounts, type Run, type RunCounts } from '#lib/server/runs.js';
import { countUsed, useRate } from '#lib/server/use-rule.js';

/**
 * What the owner's campaign screens read and the small writes behind them: every campaign with
 * its figures, one campaign with its runs and gifts, and the gift sets. "Used" follows the
 * restaurant's doors (`use-rule.ts`). Gifts are retired, never deleted: an issued offer's
 * `offer_item` points at its template, and its snapshot keeps what the guest was promised.
 */

type Scope = Pick<Restaurant, 'id' | 'redemption'>;

/** A campaign's figures, all time. `sent` and `failed` count messages, both channels. */
export interface CampaignFigures {
  sent: number;
  failed: number;
  issued: number;
  used: number;
  /** `used / issued`; null before anything is issued. */
  rate: number | null;
}

export type CampaignSummary = Pick<
  Campaign,
  'id' | 'type' | 'name' | 'status' | 'channels' | 'scheduledFor' | 'sentAt' | 'createdAt'
> &
  CampaignFigures;

const TYPE_ORDER: CampaignType[] = ['welcome', 'birthday', 'referral', 'broadcast'];

/** Message and offer counts per campaign, for the campaigns in `where`. */
async function figures(r: Scope, where: SQL | undefined): Promise<Map<string, CampaignFigures>> {
  const [sends, offers] = await Promise.all([
    db()
      .select({
        id: message.campaignId,
        sent: sql<number>`count(*) filter (where ${message.status} = 'sent')::int`,
        failed: sql<number>`count(*) filter (where ${message.status} = 'failed')::int`,
      })
      .from(message)
      .innerJoin(campaign, eq(campaign.id, message.campaignId))
      .where(and(eq(message.restaurantId, r.id), where))
      .groupBy(message.campaignId),
    db()
      .select({
        id: offer.campaignId,
        issued: sql<number>`count(*)::int`,
        used: countUsed(r.redemption),
      })
      .from(offer)
      .innerJoin(campaign, eq(campaign.id, offer.campaignId))
      .where(and(eq(offer.restaurantId, r.id), where))
      .groupBy(offer.campaignId),
  ]);
  const byId = new Map<string, CampaignFigures>();
  const of = (id: string) => {
    let found = byId.get(id);
    if (!found) byId.set(id, (found = { sent: 0, failed: 0, issued: 0, used: 0, rate: null }));
    return found;
  };
  for (const row of sends) Object.assign(of(row.id), { sent: row.sent, failed: row.failed });
  for (const row of offers) {
    Object.assign(of(row.id), { issued: row.issued, used: row.used, rate: useRate(row) });
  }
  return byId;
}

const none = (): CampaignFigures => ({ sent: 0, failed: 0, issued: 0, used: 0, rate: null });

/** Every campaign of the restaurant: the automations in their fixed order, then broadcasts, newest first. */
export async function listCampaigns(r: Scope): Promise<CampaignSummary[]> {
  const [rows, counts] = await Promise.all([
    db()
      .select({
        id: campaign.id,
        type: campaign.type,
        name: campaign.name,
        status: campaign.status,
        channels: campaign.channels,
        scheduledFor: campaign.scheduledFor,
        sentAt: campaign.sentAt,
        createdAt: campaign.createdAt,
      })
      .from(campaign)
      .where(eq(campaign.restaurantId, r.id))
      .orderBy(desc(campaign.createdAt), desc(campaign.id)),
    figures(r, undefined),
  ]);
  return rows
    .map((row) => ({ ...row, ...(counts.get(row.id) ?? none()) }))
    .sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
}

/** One gift of a set, with how it has done: offered to `issued` guests, `picked` by some. */
export interface GiftRow {
  id: string;
  name: string;
  description: string;
  promoCode: string | null;
  orderingUrl: string | null;
  position: number;
  retiredAt: Date | null;
  issued: number;
  picked: number;
  used: number;
}

/** A run as the campaign page lists it. `owed` is counted for a running run only. */
export type RunRow = Run & RunCounts & { owed: number | null };

export interface CampaignDetail extends CampaignSummary {
  subject: string;
  body: string;
  smsBody: string;
  templateId: string | null;
  rewardCap: number | null;
  reminderChannels: Campaign['reminderChannels'];
  reviewChannels: Campaign['reviewChannels'];
  clicked: number;
  redeemed: number;
  /** Newest first, at most 30. */
  runs: RunRow[];
  /** An automation's set, live first; a broadcast's one gift; empty for an announcement. */
  gifts: GiftRow[];
}

const qb = new QueryBuilder();

/** One campaign of this restaurant with its runs and gifts, or undefined. */
export async function getCampaign(
  r: Scope,
  campaignId: string,
): Promise<CampaignDetail | undefined> {
  const [c] = await db()
    .select()
    .from(campaign)
    .where(and(eq(campaign.id, campaignId), eq(campaign.restaurantId, r.id)))
    .limit(1);
  if (!c) return undefined;

  const giftsWhere =
    c.type === 'broadcast'
      ? c.templateId
        ? eq(offerTemplate.id, c.templateId)
        : sql`false`
      : eq(offerTemplate.campaignId, c.id);
  const [counts, [stamps], runs, gifts] = await Promise.all([
    figures(r, eq(campaign.id, c.id)),
    db()
      .select({
        clicked: sql<number>`count(*) filter (where ${offer.clickedAt} is not null)::int`,
        redeemed: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null)::int`,
      })
      .from(offer)
      .where(eq(offer.campaignId, c.id)),
    db()
      .select()
      .from(campaignRun)
      .where(eq(campaignRun.campaignId, c.id))
      .orderBy(desc(campaignRun.startedAt))
      .limit(30),
    db()
      .select({
        id: offerTemplate.id,
        name: offerTemplate.name,
        description: offerTemplate.description,
        promoCode: offerTemplate.promoCode,
        orderingUrl: offerTemplate.orderingUrl,
        position: offerTemplate.position,
        retiredAt: offerTemplate.retiredAt,
        issued: sql<number>`count(${offerItem.id})::int`,
        picked: sql<number>`count(${offer.id})::int`,
        used: countUsed(r.redemption),
      })
      .from(offerTemplate)
      // Only this campaign's offers: a library gift may ride several broadcasts.
      .leftJoin(
        offerItem,
        and(
          eq(offerItem.templateId, offerTemplate.id),
          exists(
            qb
              .select({ one: sql`1` })
              .from(offer)
              .where(and(eq(offer.id, offerItem.offerId), eq(offer.campaignId, c.id))),
          ),
        ),
      )
      .leftJoin(offer, eq(offer.chosenItemId, offerItem.id))
      .where(and(eq(offerTemplate.restaurantId, r.id), giftsWhere))
      .groupBy(offerTemplate.id)
      .orderBy(...setOrder()),
  ]);

  const ledger = await runCounts(runs.map((run) => run.id));
  const empty: RunCounts = { reached: 0, sent: 0, failed: 0, skipped: 0, pending: 0 };
  const runRows = await Promise.all(
    runs.map(async (run) => ({
      ...run,
      ...(ledger.get(run.id) ?? empty),
      owed: run.status === 'running' ? await owedCount(run.id) : null,
    })),
  );

  return {
    id: c.id,
    type: c.type,
    name: c.name,
    status: c.status,
    channels: c.channels,
    scheduledFor: c.scheduledFor,
    sentAt: c.sentAt,
    createdAt: c.createdAt,
    subject: c.subject ?? '',
    body: c.body ?? '',
    smsBody: c.smsBody ?? '',
    templateId: c.templateId,
    rewardCap: c.rewardCap,
    reminderChannels: c.reminderChannels,
    reviewChannels: c.reviewChannels,
    ...(counts.get(c.id) ?? none()),
    ...stamps,
    runs: runRows,
    gifts,
  };
}

/** Live gifts first, then the set's order, then age: positions tie while a swap is half done. */
const setOrder = () => [
  sql`${offerTemplate.retiredAt} is not null`,
  asc(offerTemplate.position),
  asc(offerTemplate.createdAt),
];

/** Live gifts a set may hold. A birthday and the referral reward are one gift each. */
export const GIFT_LIMIT: Record<Exclude<CampaignType, 'broadcast'>, number> = {
  welcome: 5,
  birthday: 1,
  referral: 1,
};

/** A gift's fields as a form posts them. `name` is the library's label; a set names its own. */
export interface GiftInput {
  name?: string;
  description: string;
  promoCode: string;
  orderingUrl: string;
}

export type GiftField = keyof GiftInput | 'form';
export type GiftProblems = { problems: [GiftField, string][] };

function giftProblems(input: GiftInput, library: boolean): [GiftField, string][] {
  const problems: [GiftField, string][] = [];
  if (library && !input.name?.trim()) {
    problems.push(['name', 'Name this gift, so you can pick it out later.']);
  }
  if (!input.description.trim()) problems.push(['description', 'Describe the gift.']);
  const code = promoCodeProblem(input.promoCode);
  if (code) problems.push(['promoCode', code]);
  if (input.orderingUrl.trim() && !isHttpUrl(input.orderingUrl.trim())) {
    problems.push([
      'orderingUrl',
      'Use a full web address starting with https://, or leave it empty.',
    ]);
  }
  return problems;
}

const giftValues = (input: GiftInput) => ({
  description: input.description.trim(),
  promoCode: promoCode(input.promoCode),
  orderingUrl: input.orderingUrl.trim() || null,
});

/** The set a template belongs to: an automation of this restaurant, or the library (null). */
type GiftSet = {
  campaignId: string;
  type: Exclude<CampaignType, 'broadcast'>;
  name: string;
} | null;

async function setOf(
  restaurantId: string,
  campaignId: string | null,
): Promise<GiftSet | undefined> {
  if (campaignId === null) return null;
  const [row] = await db()
    .select({ campaignId: campaign.id, type: campaign.type, name: campaign.name })
    .from(campaign)
    .where(and(eq(campaign.id, campaignId), eq(campaign.restaurantId, restaurantId)))
    .limit(1);
  // A broadcast owns no set: it carries one library gift through `templateId`.
  if (!row || row.type === 'broadcast') return undefined;
  return { ...row, type: row.type };
}

const inSet = (restaurantId: string, campaignId: string | null) =>
  and(
    eq(offerTemplate.restaurantId, restaurantId),
    campaignId === null
      ? isNull(offerTemplate.campaignId)
      : eq(offerTemplate.campaignId, campaignId),
  );

/** A set's gifts in order: an automation's (by id) or the library's (null). Retired ones last, on request. */
export async function listGifts(
  restaurantId: string,
  campaignId: string | null,
  { retired = false }: { retired?: boolean } = {},
) {
  return db()
    .select({
      id: offerTemplate.id,
      name: offerTemplate.name,
      description: offerTemplate.description,
      promoCode: offerTemplate.promoCode,
      orderingUrl: offerTemplate.orderingUrl,
      position: offerTemplate.position,
      retiredAt: offerTemplate.retiredAt,
    })
    .from(offerTemplate)
    .where(
      and(inSet(restaurantId, campaignId), retired ? undefined : isNull(offerTemplate.retiredAt)),
    )
    .orderBy(...setOrder());
}

const capProblem = (set: NonNullable<GiftSet>): [GiftField, string] =>
  GIFT_LIMIT[set.type] === 1
    ? ['form', 'This offer has one gift. Edit it instead.']
    : ['form', `A guest can choose from ${GIFT_LIMIT[set.type]} gifts at most. Retire one first.`];

const nextPosition = (gifts: { position: number }[]) =>
  gifts.reduce((max, g) => Math.max(max, g.position + 1), 0);

/** Adds a gift to an automation's set (up to its limit) or to the library. */
export async function addGift(
  restaurantId: string,
  campaignId: string | null,
  input: GiftInput,
): Promise<{ id: string } | GiftProblems> {
  const set = await setOf(restaurantId, campaignId);
  if (set === undefined) return { problems: [['form', 'That campaign is not here any more.']] };
  const problems = giftProblems(input, set === null);
  if (problems.length) return { problems };
  const all = await listGifts(restaurantId, campaignId, { retired: true });
  const live = all.filter((g) => g.retiredAt === null).length;
  if (set && live >= GIFT_LIMIT[set.type]) return { problems: [capProblem(set)] };
  const [created] = await db()
    .insert(offerTemplate)
    .values({
      restaurantId,
      campaignId,
      position: nextPosition(all),
      name: set ? `${set.name} ${live + 1}` : input.name!.trim(),
      ...giftValues(input),
    })
    .returning({ id: offerTemplate.id });
  return created;
}

async function giftOf(restaurantId: string, templateId: string) {
  const [row] = await db()
    .select({
      id: offerTemplate.id,
      campaignId: offerTemplate.campaignId,
      retiredAt: offerTemplate.retiredAt,
    })
    .from(offerTemplate)
    .where(and(eq(offerTemplate.id, templateId), eq(offerTemplate.restaurantId, restaurantId)))
    .limit(1);
  return row;
}

const MISSING: GiftProblems = { problems: [['form', 'That gift is not here any more.']] };

/** Rewrites a gift. Offers already issued keep their snapshot; only the next ones change. */
export async function editGift(
  restaurantId: string,
  templateId: string,
  input: GiftInput,
): Promise<{ saved: true } | GiftProblems> {
  const gift = await giftOf(restaurantId, templateId);
  if (!gift) return MISSING;
  const library = gift.campaignId === null;
  const problems = giftProblems(input, library);
  if (problems.length) return { problems };
  await db()
    .update(offerTemplate)
    .set({ ...giftValues(input), ...(library ? { name: input.name!.trim() } : {}) })
    .where(eq(offerTemplate.id, gift.id));
  return { saved: true };
}

/** Rewrites a set's live positions to 0..n-1 in one statement, so no guest sees half an order. */
async function renumber(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const cases = sql.join(
    ids.map((id, index) => sql`when ${id} then ${index}::integer`),
    sql` `,
  );
  await db()
    .update(offerTemplate)
    .set({ position: sql`case ${offerTemplate.id} ${cases} else ${offerTemplate.position} end` })
    .where(inArray(offerTemplate.id, ids));
}

/** Moves a live gift one place up or down its set. At the end already, nothing changes. */
export async function moveGift(
  restaurantId: string,
  templateId: string,
  direction: 'up' | 'down',
): Promise<boolean> {
  const gift = await giftOf(restaurantId, templateId);
  if (!gift || gift.retiredAt) return false;
  const ids = (await listGifts(restaurantId, gift.campaignId)).map((g) => g.id);
  const from = ids.indexOf(templateId);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (to < 0 || to >= ids.length) return true;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  await renumber(ids);
  return true;
}

/**
 * Retires a gift: it stops going out and keeps its figures. An automation's last live gift is
 * refused, counted inside the statement so two retires cannot each leave the other the last.
 * A library gift may go any time; a broadcast still holding it refuses to start.
 */
export async function retireGift(
  restaurantId: string,
  templateId: string,
): Promise<{ retired: true } | GiftProblems> {
  const gift = await giftOf(restaurantId, templateId);
  if (!gift || gift.retiredAt) return MISSING;
  const others = gift.campaignId
    ? sql`and (select count(*) from ${offerTemplate} others where others."campaign_id" = ${gift.campaignId} and others."retired_at" is null) > 1`
    : sql``;
  const [retired] = await db().execute<{ id: string }>(
    sql`update ${offerTemplate} set "retired_at" = now()
      where ${offerTemplate.id} = ${gift.id} and ${offerTemplate.retiredAt} is null ${others}
      returning ${offerTemplate.id}`,
    'objects',
  );
  if (!retired) {
    return {
      problems: [['form', 'This is the last gift on offer. Add another before retiring it.']],
    };
  }
  if (gift.campaignId) {
    await renumber((await listGifts(restaurantId, gift.campaignId)).map((g) => g.id));
  }
  return { retired: true };
}

/** Puts a retired gift back at the end of its set, if the set has room. */
export async function restoreGift(
  restaurantId: string,
  templateId: string,
): Promise<{ restored: true } | GiftProblems> {
  const gift = await giftOf(restaurantId, templateId);
  if (!gift || !gift.retiredAt) return MISSING;
  const set = await setOf(restaurantId, gift.campaignId);
  if (set === undefined) return MISSING;
  const all = await listGifts(restaurantId, gift.campaignId, { retired: true });
  if (set && all.filter((g) => g.retiredAt === null).length >= GIFT_LIMIT[set.type]) {
    return { problems: [capProblem(set)] };
  }
  await db()
    .update(offerTemplate)
    .set({ retiredAt: null, position: nextPosition(all) })
    .where(eq(offerTemplate.id, gift.id));
  return { restored: true };
}
