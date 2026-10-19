import { error, fail } from '@sveltejs/kit';
import { and, count, eq, gte, isNotNull, sql, type SQL } from 'drizzle-orm';
import { countOf, formatCount } from '#lib/format.js';
import { redeemsInStore } from '#lib/redemption.js';
import { sendsSms } from '#lib/sms.js';
import { restaurantOf } from '#lib/server/access.js';
import {
  AUTOMATION_POLICY,
  AUTOMATION_TYPES,
  addOffer,
  automationRow,
  automationTemplates,
  findAutomation,
  hasRoom,
  moveOffer,
  offerFromForm,
  previewMessage,
  restoreOffer,
  retireOffer,
  saveOffer,
  SAMPLE_GUEST,
  switchAutomation,
  switchTexts,
  type AutomationCampaign,
  type AutomationType,
  type OfferSetFailure,
  type TextSwitch
} from '#lib/server/automations.js';
import { automationStats, offerStats } from '#lib/server/campaign-stats.js';
import { generateToken } from '#lib/server/codes.js';
import { localToday } from '#lib/server/dashboard.js';
import { db } from '#lib/server/db/index.js';
import { customer, type Restaurant } from '#lib/server/db/schema.js';
import type { Message } from '#lib/server/messages.js';
import {
  REFERRAL_DEFAULTS,
  REWARD_CAP_MAX,
  referralStats,
  rewardCapProblem,
  setRewardCap
} from '#lib/server/referrals.js';
import { smsEligible } from '#lib/server/sending.js';
// Who a switch would text comes from the stage records the job selects by.
import { countOwedTexts, stageFollows } from '#lib/server/stages.js';
import { formText } from '#lib/server/validation.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** The type in the URL, validated rather than cast: it reaches a `campaign.type` comparison. */
function typeOf(params: { type: string }): AutomationType {
  const found = AUTOMATION_TYPES.find((t) => t === params.type);
  if (!found) error(404, 'There is no automation of that kind.');
  return found;
}

const notSetUp = (type: AutomationType) => `This restaurant has no ${type} offer set up yet.`;

/** "1 guest is", "3 guests are". */
const guests = (n: number, one: string, many: string) =>
  `${countOf(n, 'guest')} ${n === 1 ? one : many}`;

async function textableGuests(restaurantId: string, where: SQL): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(customer)
    .where(and(eq(customer.restaurantId, restaurantId), smsEligible(), where));
  return n;
}

/**
 * Who turning this automation's own texts on would reach, in words. Not the SMS
 * list: the welcome text fires at signup, so it reaches nobody already on it.
 */
async function textAudience(rest: Restaurant, type: AutomationType, status: string) {
  if (type === 'referral') {
    // Like the reminder: guests already in the invite window are owed a text on
    // the next pass, and while the programme is off nothing is owed at all.
    if (status !== 'active') {
      return 'The programme is switched off, so no text goes out until you turn it on. When it is on, the invite, and each reward a guest earns, goes by text as well as email.';
    }
    const waiting = await countOwedTexts('referral-invite', { restaurantId: rest.id });
    const after =
      'From here on the invite, and each reward a guest earns, goes by text as well as email.';
    if (waiting === 0) {
      return `Nobody is currently inside the invite window, so nothing goes out immediately. ${after}`;
    }
    return `${guests(waiting, 'is', 'are')} already inside the invite window and would be texted on the next hourly run, not just guests from here on. ${after}`;
  }

  if (type === 'birthday') {
    const n = await textableGuests(rest.id, isNotNull(customer.birthdayMonth));
    return `${guests(n, 'has', 'have')} a birthday on file and agreed to texts. Each gets one text a year, on the day.`;
  }

  // Driven by signups, so the bound is the recent joining rate.
  const n = await textableGuests(rest.id, gte(customer.createdAt, sql`now() - interval '30 days'`));
  return `Guests already on your list are not texted by this. It goes out as people join. ${formatCount(n)} joined in the last 30 days and agreed to texts, so that is roughly the month ahead.`;
}

/** The reminder switch reaches every guest already inside its window on the next pass. */
async function reminderAudience(restaurantId: string, campaignId: string) {
  const waiting = await countOwedTexts('reminder', { restaurantId, campaignId });
  if (waiting === 0) {
    return 'Nobody is currently inside the reminder window, so nothing goes out immediately. Guests reaching it from now on will be texted as well as emailed.';
  }
  return `${guests(waiting, 'is', 'are')} already inside the reminder window and would be texted on the next hourly run, not just guests from here on. Everyone reaching it afterwards is texted too.`;
}

async function reviewAudience(rest: Restaurant, campaignId: string) {
  // No review link, no review request on either channel: the switch buys nothing.
  if (!rest.googleReviewUrl) {
    return 'This restaurant has no Google review link yet, so there is nowhere to send guests and no review text goes out, on this switch or off it, until an admin adds one.';
  }
  const waiting = await countOwedTexts('review-request', { restaurantId: rest.id, campaignId });
  if (waiting === 0) {
    return 'Nobody is currently owed a review text, so nothing goes out immediately. From here on, the text follows a day or two after a guest uses their gift, online or in store.';
  }
  return `${guests(waiting, 'has', 'have')} used their gift in the review window without a review text and would be texted on the next hourly run. From here on, the text follows a day or two after a guest uses it, online or in store.`;
}

/**
 * Every message the automation sends, composed as the real send composes it:
 * its own, then each follow-up stage that follows it. The token is real-length
 * so the text is measured against a real link.
 */
function previewStages(
  rest: Restaurant,
  type: AutomationType,
  found: AutomationCampaign,
  origin: string
) {
  const offer = { token: generateToken() };
  const gifts = found.offers.map((o) => ({ description: o.description, promoCode: o.promoCode }));
  // Single-offer automations send the first; its real code, since it spends septets.
  const gift = gifts[0];
  const gifted = redeemsInStore(rest.redemption) ? 'their gift' : 'their ordering link';

  const stage = (
    label: string,
    when: string,
    message: Message,
    channels: string,
    blocked: string | null = null
  ) => ({
    label,
    when,
    blocked,
    ...previewMessage(message, rest, SAMPLE_GUEST, origin, sendsSms(channels))
  });

  const own = {
    welcome: () => [
      stage(
        'Welcome offer',
        'The moment a guest joins your VIP list',
        { type: 'welcome', offer, gifts },
        found.channels
      )
    ],
    birthday: () => [
      stage(
        'Birthday offer',
        "On the guest's birthday, in the morning",
        { type: 'birthday', offer, gift },
        found.channels
      )
    ],
    referral: () => [
      stage(
        'Referral invite',
        `About an hour after a guest who joined at your restaurant uses ${gifted}, in the daytime`,
        {
          type: 'referral-invite',
          referralCode: 'a1b2c3d4e5f6',
          reward: gift.description,
          cap: found.rewardCap ?? REFERRAL_DEFAULTS.cap
        },
        found.channels
      ),
      stage(
        'Referral reward',
        `Within the hour after a friend they invited uses ${gifted}`,
        { type: 'referral-reward', offer, gift, friendName: 'Marco' },
        found.channels
      )
    ]
  } satisfies Record<AutomationType, () => unknown[]>;

  return [
    ...own[type](),
    ...(stageFollows('reminder', type)
      ? [
          stage(
            'Reminder',
            `A few days later, if ${gifted} has not been used`,
            { type: 'reminder', offer, gifts },
            found.reminderChannels
          )
        ]
      : []),
    ...(stageFollows('review-request', type)
      ? [
          stage(
            'Review request',
            `A day or two after they use ${gifted}`,
            { type: 'review-request', offer },
            found.reviewChannels,
            rest.googleReviewUrl
              ? null
              : 'Not sent: this restaurant has no Google review link yet, so there is nowhere to send the guest.'
          )
        ]
      : [])
  ];
}

export const load = (async ({ locals, params, url }) => {
  const rest = restaurantOf({ locals, params });
  const type = typeOf(params);
  const found = await findAutomation(rest.id, type);
  if (!found) error(404, notSetUp(type));

  const scope = {
    campaignId: found.campaignId,
    timezone: rest.timezone,
    redemption: rest.redemption
  };
  const hasReminder = stageFollows('reminder', type);
  const hasReview = stageFollows('review-request', type);
  const [stats, perOffer, all, ownAudience, reminder, review, referral] = await Promise.all([
    automationStats(scope),
    offerStats(scope),
    automationTemplates(found.campaignId, { includeRetired: true }),
    textAudience(rest, type, found.status),
    hasReminder ? reminderAudience(rest.id, found.campaignId) : null,
    hasReview ? reviewAudience(rest, found.campaignId) : null,
    type === 'referral'
      ? automationRow(rest.id, 'welcome').then((welcome) =>
          referralStats(rest.id, found.campaignId, welcome?.campaignId)
        )
      : null
  ]);

  return {
    type,
    canSwitchOff: AUTOMATION_POLICY[type].canSwitchOff,
    active: found.status === 'active',
    offers: found.offers,
    retired: all.filter((t) => t.retiredAt !== null),
    offerStats: perOffer,
    maxOffers: AUTOMATION_POLICY[type].maxOffers,
    canAddOffer: hasRoom(type, found.offers.length),
    // The columns, not booleans: 'sms' alone means no email goes out.
    channels: found.channels,
    reminderChannels: hasReminder ? found.reminderChannels : null,
    reviewChannels: hasReview ? found.reviewChannels : null,
    audience: { own: ownAudience, reminder, review },
    stages: previewStages(rest, type, found, url.origin),
    stats,
    redemption: rest.redemption,
    referral: referral && {
      cap: found.rewardCap ?? REFERRAL_DEFAULTS.cap,
      capMax: REWARD_CAP_MAX,
      stats: referral
    },
    // The restaurant's day, not the browser's, for the chart's buckets.
    today: localToday(rest.timezone)
  };
}) satisfies PageServerLoad;

const OFFER_SET_MESSAGES: Record<OfferSetFailure, (type: AutomationType) => string> = {
  'no-campaign': notSetUp,
  missing: () => 'That offer is no longer here. Reload the page.',
  cap: (type) =>
    AUTOMATION_POLICY[type].maxOffers === 1
      ? 'This automation sends one offer.'
      : `You can send up to ${AUTOMATION_POLICY[type].maxOffers} ${type} offers at once. Retire one to make room.`,
  last: (type) =>
    `The ${type} offer needs at least one offer to send. Add another before retiring this one.`
};

/** An offer-set writer's answer, as the action returns it. */
function answered(
  result: { ok: true } | { ok: false; reason: OfferSetFailure },
  type: AutomationType
) {
  if (result.ok) return { ok: true as const };
  const status = result.reason === 'no-campaign' || result.reason === 'missing' ? 404 : 400;
  return fail(status, { message: OFFER_SET_MESSAGES[result.reason](type) });
}

/** The restaurant, the automation and the posted form every offer action reads. */
async function posted(event: RequestEvent) {
  const formData = await event.request.formData();
  return {
    rest: restaurantOf(event),
    type: typeOf(event.params),
    formData,
    // Scoped by the restaurant's own automation in every writer, so another's id matches nothing.
    templateId: formText(formData, 'templateId')
  };
}

async function textSwitch(event: RequestEvent, column: TextSwitch) {
  const rest = restaurantOf(event);
  const type = typeOf(event.params);
  const result = await switchTexts(rest.id, type, column);
  if (result.ok) return { texts: result.texts };
  if (result.reason === 'no-campaign') return fail(404, { message: notSetUp(type) });
  return fail(409, {
    message:
      'This campaign is set to send by text only, so this switch cannot turn texts off. That would leave it with no way to reach anyone. Change its channels first.'
  });
}

export const actions = {
  saveOffer: async (event) => {
    const { rest, type, formData, templateId } = await posted(event);
    const parsed = offerFromForm(formData);
    if ('message' in parsed) return fail(400, { message: parsed.message });
    return answered(await saveOffer(rest.id, type, templateId, parsed.values), type);
  },

  addOffer: async (event) => {
    const { rest, type, formData } = await posted(event);
    const parsed = offerFromForm(formData);
    if ('message' in parsed) return fail(400, { message: parsed.message });
    return answered(await addOffer(rest.id, type, parsed.values), type);
  },

  // The direction is posted, not the position: a stale page can name a neighbour that moved.
  moveOffer: async (event) => {
    const { rest, type, formData, templateId } = await posted(event);
    const direction = formText(formData, 'direction');
    if (direction !== 'up' && direction !== 'down') {
      return fail(400, { message: 'That is not a direction.' });
    }
    return answered(await moveOffer(rest.id, type, templateId, direction), type);
  },

  retireOffer: async (event) => {
    const { rest, type, templateId } = await posted(event);
    return answered(await retireOffer(rest.id, type, templateId), type);
  },

  restoreOffer: async (event) => {
    const { rest, type, templateId } = await posted(event);
    return answered(await restoreOffer(rest.id, type, templateId), type);
  },

  toggle: async ({ locals, params }) => {
    const rest = restaurantOf({ locals, params });
    const type = typeOf(params);
    const result = await switchAutomation(rest.id, type);
    if (result.ok) return { active: result.active };
    return result.reason === 'always-on'
      ? fail(400, { message: 'The welcome offer cannot be switched off.' })
      : fail(404, { message: notSetUp(type) });
  },

  // Referral only: no other campaign reads the column.
  saveCap: async ({ locals, params, request }) => {
    const rest = restaurantOf({ locals, params });
    if (typeOf(params) !== 'referral') {
      return fail(400, { capMessage: 'Only the referral programme has a reward limit.' });
    }
    const cap = Number(formText(await request.formData(), 'cap') || NaN);
    const problem = rewardCapProblem(cap);
    if (problem) return fail(400, { capMessage: problem });
    if (!(await setRewardCap(rest.id, cap))) {
      return fail(404, { capMessage: notSetUp('referral') });
    }
    return { capSaved: true as const };
  },

  // Three actions rather than one taking a column name: a posted column name is
  // a field somebody can post something else in.
  toggleText: (event) => textSwitch(event, 'channels'),

  toggleReminderText: async (event) => {
    const type = typeOf(event.params);
    if (!stageFollows('reminder', type)) {
      return fail(400, { message: `The ${type} offer sends no reminder.` });
    }
    return textSwitch(event, 'reminderChannels');
  },

  toggleReviewText: async (event) => {
    if (!stageFollows('review-request', typeOf(event.params))) {
      return fail(400, { message: 'Only the welcome offer sends review request texts.' });
    }
    return textSwitch(event, 'reviewChannels');
  }
} satisfies Actions;
