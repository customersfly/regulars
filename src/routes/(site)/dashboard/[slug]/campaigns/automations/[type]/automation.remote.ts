import { error, invalid } from '@sveltejs/kit';
import { form, getRequestEvent, query } from '$app/server';
import * as v from 'valibot';
import {
  AUTOMATION_TYPES,
  listAutomations,
  REWARD_CAP_MAX,
  setRewardCap,
  switchAutomation,
  switchTexts,
  textSwitchCount,
  type Automation,
} from '#lib/server/automations.js';
import { getCampaign, GIFT_LIMIT } from '#lib/server/campaigns.js';
import { requireRestaurant } from '#lib/server/guards.js';
import { listPartners } from '#lib/server/partners.js';
import { referralFunnel } from '#lib/server/referral-rewards.js';
import { automationPreviews } from '../../previews.server.js';

const slug = v.pipe(v.string(), v.minLength(1));
// A string, so an unknown type is the page's 404 rather than a validation error.
const type = v.string();
const column = v.picklist(['channels', 'reminderChannels', 'reviewChannels']);
// The state asked for, never a flip: a page gone stale cannot switch the wrong way.
const on = v.pipe(
  v.picklist(['true', 'false']),
  v.transform((value) => value === 'true'),
);

const MISSING = 'This restaurant has no such automation. Ask your operator to set it up.';

async function automation(slugValue: string, typeValue: string) {
  const r = await requireRestaurant(slugValue);
  if (!AUTOMATION_TYPES.some((t) => t === typeValue)) error(404, MISSING);
  return { r, type: typeValue as Automation };
}

/** One automation's page: its state, gifts, figures, message previews and, for referrals, the funnel. */
export const getAutomation = query(v.object({ slug, type }), async (args) => {
  const { r, type } = await automation(args.slug, args.type);
  const a = (await listAutomations(r.id)).find((x) => x.type === type);
  if (!a) error(404, MISSING);
  const origin = new URL(getRequestEvent().request.url).origin;
  const referral = type === 'referral';
  const [detail, funnel, partners] = await Promise.all([
    getCampaign(r, a.campaignId),
    referral ? referralFunnel(r.id) : null,
    referral ? listPartners(r.id) : [],
  ]);
  if (!detail) error(404, MISSING);
  return {
    type,
    campaignId: a.campaignId,
    active: a.active,
    canSwitchOff: a.canSwitchOff,
    channels: a.channels,
    reminderChannels: a.reminderChannels,
    reviewChannels: a.reviewChannels,
    rewardCap: a.rewardCap,
    rewardCapMax: REWARD_CAP_MAX,
    giftLimit: GIFT_LIMIT[type],
    gifts: detail.gifts,
    figures: {
      sent: detail.sent,
      failed: detail.failed,
      issued: detail.issued,
      used: detail.used,
      rate: detail.rate,
      clicked: detail.clicked,
      redeemed: detail.redeemed,
    },
    redemption: r.redemption,
    previews: automationPreviews(r, a, origin),
    funnel,
    // Live codes only; retired ones are the operator's to see.
    partners: partners
      .filter((p) => p.retiredAt === null)
      .map((p) => ({
        key: p.key,
        name: p.name,
        signups: p.signups,
        cardReady: p.qrPdfKey !== null,
      })),
  };
});

/** Who turning this text switch on would text on the next hourly run. */
export const getTextSwitchCount = query(v.object({ slug, type, column }), async (args) => {
  const { r, type } = await automation(args.slug, args.type);
  return textSwitchCount(r.id, type, args.column);
});

export const switchOn = form(v.object({ slug, type, on }), async (args) => {
  const { r, type } = await automation(args.slug, args.type);
  const result = await switchAutomation(r.id, type, args.on);
  if (!result.ok) {
    invalid(result.reason === 'always-on' ? 'The welcome offer is always on.' : MISSING);
  }
  return { active: result.active };
});

const TEXT_REFUSALS = {
  'no-campaign': MISSING,
  'no-such-switch': 'This automation has no such text.',
  'text-only':
    'This message goes by text only, so turning texts off would leave it no way to reach anyone. Ask your operator to change its channels.',
};

export const switchText = form(v.object({ slug, type, column, on }), async (args) => {
  const { r, type } = await automation(args.slug, args.type);
  const result = await switchTexts(r.id, type, args.column, args.on);
  if (!result.ok) invalid(TEXT_REFUSALS[result.reason]);
  return { texts: result.texts };
});

// An empty box posts nothing, which reads as no number at all.
export const saveRewardCap = form(
  v.object({ slug, cap: v.optional(v.number()) }),
  async (args, issue) => {
    const r = await requireRestaurant(args.slug);
    if (!(await setRewardCap(r.id, args.cap ?? Number.NaN))) {
      invalid(issue.cap(`Choose a whole number from 1 to ${REWARD_CAP_MAX}.`));
    }
    return { cap: args.cap };
  },
);
