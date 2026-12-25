import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { sendsSms } from '#lib/sms.js';
import { db, type Db, type Tx } from '#lib/server/db/index.js';
import {
  campaign,
  offerTemplate,
  type CampaignType,
  type Channels,
} from '#lib/server/db/schema.js';
import { DEFAULT_REWARD_CAP } from '#lib/server/messages.js';
import type { GiftTemplate } from '#lib/server/offers.js';
import { countOwedTexts, stageOfSwitch, STAGES, type ChannelColumn } from '#lib/server/stages.js';

/** The gift a new restaurant's welcome opens with. */
export interface WelcomeGift {
  description: string;
  promoCode: string | null;
}

export type Automation = Exclude<CampaignType, 'broadcast'>;

export const AUTOMATION_TYPES: readonly Automation[] = ['welcome', 'birthday', 'referral'];

// The welcome is never off: switched off it would take signups and give nothing back. The
// referral is born ready but off, because the restaurant must agree to honour the reward.
const DEFAULTS: Record<Automation, { name: string; status: 'active' | 'draft' }> = {
  welcome: { name: 'Welcome offer', status: 'active' },
  birthday: { name: 'Birthday offer', status: 'active' },
  referral: { name: 'Refer a friend', status: 'draft' },
};

const REFERRAL_REWARD = '$5 off $15';

/**
 * Creates whichever of the welcome, birthday and referral automations the restaurant lacks,
 * each with its first gift, and never touches one that exists. Given `welcome`, it is creating
 * the restaurant: each starts in its default state, and the birthday opens on the welcome's
 * words without its code. Without it, gaps are filled from the welcome on file and start off.
 * The partial unique indexes on `campaign.type` are the lock, so two calls make one of each.
 */
export async function ensureAutomations(
  restaurantId: string,
  { welcome, tx }: { welcome?: WelcomeGift; tx?: Db | Tx } = {},
): Promise<void> {
  const run = async (t: Db | Tx) => {
    const status = (type: Automation) => (welcome ? DEFAULTS[type].status : 'draft');
    if (welcome) await create(t, restaurantId, 'welcome', 'active', welcome);
    const words = welcome?.description ?? (await welcomeWords(t, restaurantId));
    if (words) {
      await create(t, restaurantId, 'birthday', status('birthday'), {
        description: words,
        promoCode: null,
      });
    }
    await create(
      t,
      restaurantId,
      'referral',
      status('referral'),
      { description: REFERRAL_REWARD, promoCode: null },
      DEFAULT_REWARD_CAP,
    );
  };
  await (tx ? run(tx) : db().transaction(run));
}

async function create(
  t: Db | Tx,
  restaurantId: string,
  type: Automation,
  status: 'active' | 'draft',
  gift: WelcomeGift,
  rewardCap: number | null = null,
): Promise<void> {
  const { name } = DEFAULTS[type];
  const [row] = await t
    .insert(campaign)
    .values({ restaurantId, type, name, channels: 'both', status, rewardCap })
    .onConflictDoNothing()
    .returning({ id: campaign.id });
  if (!row) return;
  await t.insert(offerTemplate).values({
    restaurantId,
    campaignId: row.id,
    name,
    description: gift.description,
    promoCode: gift.promoCode,
  });
}

/** The welcome's first live gift, which a birthday created later opens on. */
async function welcomeWords(t: Db | Tx, restaurantId: string): Promise<string | undefined> {
  const [row] = await t
    .select({ description: offerTemplate.description })
    .from(offerTemplate)
    .innerJoin(campaign, eq(campaign.id, offerTemplate.campaignId))
    .where(
      and(
        eq(campaign.restaurantId, restaurantId),
        eq(campaign.type, 'welcome'),
        isNull(offerTemplate.retiredAt),
      ),
    )
    .orderBy(asc(offerTemplate.position))
    .limit(1);
  return row?.description;
}

/** An automation as the owner's screens show it. */
export interface AutomationState {
  type: Automation;
  campaignId: string;
  name: string;
  active: boolean;
  /** False for the welcome, which is always on. */
  canSwitchOff: boolean;
  /** The automation's own message. */
  channels: Channels;
  /** A follow-up stage's channels, null when no such stage follows this automation. */
  reminderChannels: Channels | null;
  reviewChannels: Channels | null;
  /** Referral only: rewards one guest may earn, the default when unset. */
  rewardCap: number | null;
  /** Live gifts in their set order. */
  gifts: GiftTemplate[];
}

/** The restaurant's automations in `AUTOMATION_TYPES` order, with their state and live gifts. */
export async function listAutomations(restaurantId: string): Promise<AutomationState[]> {
  const rows = await db()
    .select()
    .from(campaign)
    .where(
      and(eq(campaign.restaurantId, restaurantId), inArray(campaign.type, [...AUTOMATION_TYPES])),
    );
  const gifts = rows.length
    ? await db()
        .select({
          campaignId: offerTemplate.campaignId,
          id: offerTemplate.id,
          position: offerTemplate.position,
          description: offerTemplate.description,
          promoCode: offerTemplate.promoCode,
          orderingUrl: offerTemplate.orderingUrl,
        })
        .from(offerTemplate)
        .where(
          and(
            inArray(
              offerTemplate.campaignId,
              rows.map((r) => r.id),
            ),
            isNull(offerTemplate.retiredAt),
          ),
        )
        .orderBy(asc(offerTemplate.position), asc(offerTemplate.createdAt))
    : [];
  return AUTOMATION_TYPES.flatMap((type) => {
    const row = rows.find((r) => r.type === type);
    if (!row) return [];
    const stageColumn = (column: ChannelColumn) =>
      stageOfSwitch(type, column) ? row[column] : null;
    return {
      type,
      campaignId: row.id,
      name: row.name,
      active: row.status === 'active',
      canSwitchOff: type !== 'welcome',
      channels: row.channels,
      reminderChannels: stageColumn('reminderChannels'),
      reviewChannels: stageColumn('reviewChannels'),
      rewardCap: type === 'referral' ? (row.rewardCap ?? DEFAULT_REWARD_CAP) : null,
      gifts: gifts
        .filter((g) => g.campaignId === row.id)
        .map(({ campaignId: _campaignId, ...gift }) => gift),
    };
  });
}

async function automationId(restaurantId: string, type: Automation): Promise<string | undefined> {
  const [row] = await db()
    .select({ id: campaign.id })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .limit(1);
  return row?.id;
}

export type SwitchResult =
  | { ok: true; active: boolean }
  | { ok: false; reason: 'no-campaign' | 'always-on' };

/** Turns an automation on or off: the state asked for, so a stale page cannot flip it wrongly. */
export async function switchAutomation(
  restaurantId: string,
  type: Automation,
  on: boolean,
): Promise<SwitchResult> {
  if (type === 'welcome') return { ok: false, reason: 'always-on' };
  const [row] = await db()
    .update(campaign)
    .set({ status: on ? 'active' : 'draft' })
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .returning({ id: campaign.id });
  return row ? { ok: true, active: on } : { ok: false, reason: 'no-campaign' };
}

export type TextSwitchResult =
  | { ok: true; texts: boolean }
  | { ok: false; reason: 'no-campaign' | 'no-such-switch' | 'text-only' };

/**
 * Turns one of an automation's texts on or off, moving the column between 'email' and 'both':
 * its own message (`channels`) or a follow-up stage that follows it. The state asked for.
 */
export async function switchTexts(
  restaurantId: string,
  type: Automation,
  column: ChannelColumn,
  on: boolean,
): Promise<TextSwitchResult> {
  if (column !== 'channels' && !stageOfSwitch(type, column)) {
    return { ok: false, reason: 'no-such-switch' };
  }
  const [row] = await db()
    .select({ id: campaign.id, current: campaign[column] })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .limit(1);
  if (!row) return { ok: false, reason: 'no-campaign' };
  if (sendsSms(row.current) === on) return { ok: true, texts: on };
  // Text-only (no screen writes it) has no email to fall back to.
  if (row.current === 'sms') return { ok: false, reason: 'text-only' };
  await db()
    .update(campaign)
    .set({ [column]: on ? 'both' : 'email' })
    .where(eq(campaign.id, row.id));
  return { ok: true, texts: on };
}

/**
 * How many guests turning this text switch on would text on the next hourly run: those inside
 * its stage's window and owed the text, from the same `STAGES` record the job selects with.
 * Zero for an automation's own message (the welcome texts as guests join, the birthday on the
 * day), which reaches nobody at once.
 */
export async function textSwitchCount(
  restaurantId: string,
  type: Automation,
  column: ChannelColumn,
  now = new Date(),
): Promise<number> {
  const kind = stageOfSwitch(type, column);
  if (!kind) return 0;
  const campaignId = await automationId(restaurantId, type);
  if (!campaignId) return 0;
  const scoped = STAGES[kind].textSwitch.of === 'issuer';
  return countOwedTexts(kind, { restaurantId, campaignId: scoped ? campaignId : undefined }, now);
}

/** Mirrors `campaign_reward_cap_valid`. */
export const REWARD_CAP_MAX = 50;

/** Sets how many rewards one guest may earn. False for a bad cap or no programme. */
export async function setRewardCap(restaurantId: string, cap: number): Promise<boolean> {
  if (!Number.isInteger(cap) || cap < 1 || cap > REWARD_CAP_MAX) return false;
  const rows = await db()
    .update(campaign)
    .set({ rewardCap: cap })
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'referral')))
    .returning({ id: campaign.id });
  return rows.length > 0;
}
