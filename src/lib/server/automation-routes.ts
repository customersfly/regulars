import { modeOf } from '$lib/redemption';
import { error, fail, type Actions, type RequestEvent } from '@sveltejs/kit';
import { and, count, eq, gt, gte, isNotNull, isNull, lte, notExists, sql } from 'drizzle-orm';
import { previewAutomation } from './automation-preview';
import { automationStats, offerStats } from './campaign-stats';
import { localToday } from './dashboard-history';
import { db } from './db';
import { campaign, customer, message, offer, restaurant } from './db/schema';
import {
  AUTOMATION_TYPES,
  MAX_WELCOME_OFFERS,
  addAutomationTemplate,
  automationTemplates,
  findCampaign,
  findCampaignRow,
  findWelcomeCampaign,
  moveAutomationTemplate,
  restoreAutomationTemplate,
  retireAutomationTemplate,
  saveAutomationTemplate,
  type AutomationType,
  type OfferSetFailure
} from './offers';
import type { ScheduledKind } from './ledger';
import {
  REFERRAL_DEFAULTS,
  REWARD_CAP_MAX,
  referralStats,
  rewardCapProblem,
  setRewardCap
} from './referrals';
import { referralCampaign, referralJoin, sendsSms, smsEligible, unengaged } from './sending';
import { parseOfferLink, parsePromoCode } from './validation';
// The windows, the stage policy and who is inside each window come from the job
// that selects on them; the page must not compute its own.
import { inviteDueWhere, reviewDueWhere, stageFollows, windows } from './sequence';

/**
 * The load function and actions behind one automation's own page,
 * `/dashboard/[slug]/campaigns/automations/[type]`. A POST runs no parent load,
 * so the `resolve` a route passes is the whole authorization in front of every action.
 */

type Resolve = (event: RequestEvent) => Promise<{
  id: string;
  timezone: string;
  pausedAt: Date | null;
  googleReviewUrl: string | null;
  redemption: string;
}>;

/** The type in the URL, or a 404. Validated rather than cast: the segment reaches a `campaign.type` comparison. */
export function automationTypeFrom(value: string | undefined): AutomationType {
  const found = AUTOMATION_TYPES.find((t) => t === value);
  if (!found) error(404, 'There is no automation of that kind.');
  return found;
}

export interface AutomationCopy {
  title: string;
  /** When this one sends, in the guest's terms. */
  subtitle: string;
  placeholder: string;
  canSwitchOff: boolean;
  /** Which follow-up stages this campaign's offers get: derived via `stageFollows`, never written by hand. */
  hasReminder: boolean;
  hasReview: boolean;
  /** Who gets the email, in this campaign's own terms. */
  emailAudience: string;
}

/** How each automation introduces itself, in the guest's terms. */
export const AUTOMATION_COPY: Record<AutomationType, AutomationCopy> = {
  welcome: {
    title: 'Welcome offer',
    subtitle: 'Sent the moment a guest joins your VIP list.',
    placeholder: 'A free tiramisù on your next visit',
    // Switched off, it would take signups and silently give nothing back.
    canSwitchOff: false,
    hasReminder: stageFollows('reminder', 'welcome'),
    hasReview: stageFollows('review-request', 'welcome'),
    emailAudience: 'Every guest who joins your VIP list is emailed this.'
  },
  birthday: {
    title: 'Birthday offer',
    subtitle: "Sent on a guest's birthday, in the morning.",
    placeholder: 'A free dessert to celebrate your birthday',
    canSwitchOff: true,
    hasReminder: stageFollows('reminder', 'birthday'),
    hasReview: stageFollows('review-request', 'birthday'),
    emailAudience: 'Emailed to guests who gave you their birthday, on the day itself.'
  },
  referral: {
    title: 'Refer a friend',
    subtitle:
      'Guests who joined at your restaurant are invited to share a personal link about an hour after using their welcome gift. When a friend they invite uses theirs, the guest gets this reward.',
    placeholder: REFERRAL_DEFAULTS.description,
    canSwitchOff: true,
    hasReminder: stageFollows('reminder', 'referral'),
    hasReview: stageFollows('review-request', 'referral'),
    emailAudience:
      'The invite is emailed to guests who joined at your restaurant, and the reward to guests whose friend came in.'
  }
};

/**
 * What turning this automation's texts on would actually reach, in words.
 * Not the size of the SMS list: the welcome text fires at signup, so it reaches
 * nobody already on the list.
 */
async function ownMessageAudience(restaurantId: string, type: AutomationType): Promise<string> {
  if (type === 'referral') {
    // The opposite of the welcome switch, like the reminder's: guests already
    // inside the invite window are owed a text on the next hourly pass. While
    // the programme is off nothing is owed at all, and the sentence says so
    // rather than counting nobody. The job's own restaurant gates apply.
    const programme = await findCampaignRow(restaurantId, 'referral');
    if (programme?.status !== 'active') {
      return 'The programme is switched off, so no text goes out until you turn it on. When it is on, the invite, and each reward a guest earns, goes by text as well as email.';
    }
    const [row] = await db
      .select({ n: count() })
      .from(offer)
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
      .innerJoin(campaign, eq(campaign.id, offer.campaignId))
      .innerJoin(referralCampaign, referralJoin())
      .where(
        and(
          eq(offer.restaurantId, restaurantId),
          eq(campaign.type, 'welcome'),
          inviteDueWhere(new Date()),
          eq(restaurant.isDemo, false),
          isNull(restaurant.pausedAt),
          smsEligible(),
          owedSmsFor('referral-invite')
        )
      );
    const waiting = Number(row?.n ?? 0);
    const after =
      'From here on the invite, and each reward a guest earns, goes by text as well as email.';
    if (waiting === 0) {
      return `Nobody is currently inside the invite window, so nothing goes out immediately. ${after}`;
    }
    return `${NUM.format(waiting)} guest${waiting === 1 ? ' is' : 's are'} already inside the invite window and would be texted on the next hourly run, not just guests from here on. ${after}`;
  }

  if (type === 'birthday') {
    // The pool over a year: a guest is texted on their birthday, once.
    const [row] = await db
      .select({ n: count() })
      .from(customer)
      .where(
        and(
          eq(customer.restaurantId, restaurantId),
          isNotNull(customer.birthdayMonth),
          isNotNull(customer.smsConsentAt),
          isNull(customer.smsOptedOutAt)
        )
      );
    const n = Number(row?.n ?? 0);
    return `${NUM.format(n)} guest${n === 1 ? '' : 's'} have a birthday on file and agreed to texts. Each gets one text a year, on the day.`;
  }

  // Driven by new signups, so the bound is the recent joining rate, not the list.
  const [row] = await db
    .select({ n: count() })
    .from(customer)
    .where(
      and(
        eq(customer.restaurantId, restaurantId),
        isNotNull(customer.smsConsentAt),
        isNull(customer.smsOptedOutAt),
        gte(customer.createdAt, sql`now() - interval '30 days'`)
      )
    );
  const n = Number(row?.n ?? 0);
  return `Guests already on your list are not texted by this. It goes out as people join. ${NUM.format(n)} joined in the last 30 days and agreed to texts, so that is roughly the month ahead.`;
}

/** The job's own predicate, narrowed to one stage: no SMS row for it yet. */
function owedSmsFor(kind: ScheduledKind) {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(message)
      .where(and(eq(message.offerId, offer.id), eq(message.kind, kind), eq(message.channel, 'sms')))
  );
}

/**
 * What turning the reminder texts on would reach. The opposite of the welcome
 * switch: every guest already inside the window is owed a text on the next
 * hourly pass, so the copy must not be shared.
 */
async function reminderAudience(campaignId: string): Promise<string> {
  const { reminderFrom, reminderTo } = windows(new Date());
  const [row] = await db
    .select({ n: count() })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .where(
      and(
        eq(offer.campaignId, campaignId),
        unengaged(),
        gt(offer.issuedAt, reminderFrom),
        lte(offer.issuedAt, reminderTo),
        smsEligible(),
        owedSmsFor('reminder')
      )
    );

  const waiting = Number(row?.n ?? 0);
  if (waiting === 0) {
    return 'Nobody is currently inside the reminder window, so nothing goes out immediately. Guests reaching it from now on will be texted as well as emailed.';
  }
  return `${NUM.format(waiting)} guest${waiting === 1 ? ' is' : 's are'} already inside the reminder window and would be texted on the next hourly run, not just guests from here on. Everyone reaching it afterwards is texted too.`;
}

/**
 * What turning the review request texts on would reach: every guest whose
 * engagement is already inside the window is owed a text on the next pass.
 */
async function reviewAudience(campaignId: string, hasReviewLink: boolean): Promise<string> {
  // `canRequestReview` refuses every send without a Google review link, so the
  // dialog must not price a click that buys nothing.
  if (!hasReviewLink) {
    return 'This restaurant has no Google review link yet, so there is nowhere to send guests and no review text goes out, on this switch or off it, until an admin adds one.';
  }

  // The job's own selection.
  const [row] = await db
    .select({ n: count() })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .where(
      and(
        eq(offer.campaignId, campaignId),
        reviewDueWhere(new Date()),
        smsEligible(),
        owedSmsFor('review-request')
      )
    );

  const waiting = Number(row?.n ?? 0);
  if (waiting === 0) {
    return 'Nobody is currently owed a review text, so nothing goes out immediately. From here on, the text follows a day or two after a guest uses their gift, online or in store.';
  }
  return `${NUM.format(waiting)} guest${waiting === 1 ? ' has' : 's have'} used their gift in the review window without a review text and would be texted on the next hourly run. From here on, the text follows a day or two after a guest uses it, online or in store.`;
}

const NUM = new Intl.NumberFormat('en-US');

export async function automationPageData(
  rest: {
    id: string;
    timezone: string;
    pausedAt: Date | null;
    googleReviewUrl: string | null;
    redemption: string;
  },
  type: AutomationType,
  origin: string
) {
  const found = await findCampaign(rest.id, type);
  // A restaurant provisioned before this automation existed has no row until
  // the admin form's self-heal runs.
  if (!found) {
    error(404, `This restaurant has no ${type} offer set up yet.`);
  }

  const scope = {
    campaignId: found.campaignId,
    timezone: rest.timezone,
    redemption: modeOf(rest.redemption)
  };
  const [
    preview,
    stats,
    offers,
    retired,
    ownAudience,
    reminderAudienceText,
    reviewAudienceText,
    referral
  ] = await Promise.all([
    previewAutomation(rest.id, type, found, origin),
    automationStats(scope),
    offerStats(scope),
    automationTemplates(found.campaignId, { includeRetired: true }),
    ownMessageAudience(rest.id, type),
    AUTOMATION_COPY[type].hasReminder ? reminderAudience(found.campaignId) : Promise.resolve(null),
    AUTOMATION_COPY[type].hasReview
      ? reviewAudience(found.campaignId, Boolean(rest.googleReviewUrl))
      : Promise.resolve(null),
    type === 'referral'
      ? findWelcomeCampaign(rest.id).then((welcome) =>
          referralStats(rest.id, found.campaignId, welcome?.campaignId)
        )
      : Promise.resolve(null)
  ]);

  return {
    type,
    copy: AUTOMATION_COPY[type],
    /** The offers this automation issues, in the set's own order. */
    offers: found.offers,
    retired: retired.filter((t) => t.retiredAt !== null),
    /** The same figures as the tiles, per offer. */
    offerStats: offers,
    maxOffers: MAX_WELCOME_OFFERS,
    // The birthday set is capped at one by policy, here and in the action.
    canAddOffer: type === 'welcome' && found.offers.length < MAX_WELCOME_OFFERS,
    plural: type === 'welcome',
    status: found.status,
    // A paused restaurant sends nothing (`canEmail`/`canSms` gate on it), so
    // the page must not read "Active".
    paused: rest.pausedAt !== null,
    // The columns themselves, not a boolean: the page renders all three values.
    channels: found.channels,
    reminderChannels: found.reminderChannels,
    reviewChannels: found.reviewChannels,
    preview,
    stats,
    redemption: scope.redemption,
    reminderAudience: reminderAudienceText,
    reviewAudience: reviewAudienceText,
    smsAudience: ownAudience,
    /** The programme's own controls and funnel; null on every other automation's page. */
    referral: referral && {
      cap: found.rewardCap ?? REFERRAL_DEFAULTS.cap,
      capMax: REWARD_CAP_MAX,
      stats: referral
    },
    // The restaurant's day, not the browser's: `new Date()` in the component
    // would shift every bucket.
    today: localToday(rest.timezone),
    timezone: rest.timezone
  };
}

/**
 * Flips one automation's texts on or off, by moving the named column between
 * 'email' and 'both'. Never creates a row: provisioning does, and the admin
 * form heals.
 */
type ToggleResult = { ok: true; texts: boolean } | { ok: false; reason: 'missing' | 'text-only' };

async function toggleTexts(
  restaurantId: string,
  type: AutomationType,
  column: 'channels' | 'reminderChannels' | 'reviewChannels'
): Promise<ToggleResult> {
  const [row] = await db
    .select({
      id: campaign.id,
      channels: campaign.channels,
      reminderChannels: campaign.reminderChannels,
      reviewChannels: campaign.reviewChannels
    })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .limit(1);
  if (!row) return { ok: false, reason: 'missing' };

  const current = row[column];
  // From 'sms' (text-only, which no UI writes) turning texts off would leave no
  // channel at all, so the flip is refused, and out loud: an unchanged value
  // reads as success to the caller.
  if (current === 'sms') return { ok: false, reason: 'text-only' };

  const next = sendsSms(current) ? 'email' : 'both';
  await db
    .update(campaign)
    .set({ [column]: next })
    .where(eq(campaign.id, row.id));
  return { ok: true, texts: next === 'both' };
}

/** What a refused toggle tells the owner. */
const TOGGLE_MESSAGES: Record<'missing' | 'text-only', (type: AutomationType) => string> = {
  missing: (type) => `This restaurant has no ${type} offer set up yet.`,
  'text-only': () =>
    'This campaign is set to send by text only, so this switch cannot turn texts off. That would leave it with no way to reach anyone. Change its channels first.'
};

export interface AutomationRouteContext {
  /** Whose restaurant this is — `params.id` for admin, the session for owners. */
  resolve: Resolve;
  /** Which automation this page is about, from the route and never the body. */
  type: (event: RequestEvent) => AutomationType;
}

/** What a refused edit to the offer set tells the owner. */
const OFFER_SET_MESSAGES: Record<OfferSetFailure, (type: AutomationType) => string> = {
  missing: () => 'That offer is no longer here. Reload the page.',
  cap: (type) =>
    `You can send up to ${MAX_WELCOME_OFFERS} ${type} offers at once. Retire one to make room.`,
  last: (type) =>
    `The ${type} offer needs at least one offer to send. Add another before retiring this one.`
};

const OFFER_SET_STATUS: Record<OfferSetFailure, number> = { missing: 404, cap: 400, last: 400 };

/** Every action an automation page exposes. */
export function automationActions({ resolve, type }: AutomationRouteContext) {
  /**
   * The campaign this page is about, and the offer named by the form. The
   * template id is a hidden input, so every writer scopes by restaurant and campaign.
   */
  async function offerEdit(event: RequestEvent) {
    const rest = await resolve(event);
    const kind = type(event);
    const formData = await event.request.formData();
    const found = await findCampaignRow(rest.id, kind);
    return {
      rest,
      kind,
      formData,
      campaignId: found?.id ?? null,
      templateId: formData.get('templateId')?.toString() ?? ''
    };
  }

  /**
   * The three fields an offer carries, validated. A missing Link field means
   * "leave it" (the page renders it only with an online door); present and
   * empty means "back to the ordering page".
   */
  function offerFields(formData: FormData, kind: AutomationType) {
    const description = (formData.get('description')?.toString() ?? '').trim();
    const promo = parsePromoCode(formData.get('promoCode')?.toString() ?? '');
    const link = formData.has('orderingUrl')
      ? parseOfferLink(formData.get('orderingUrl')?.toString() ?? '')
      : { url: undefined, message: null };
    if (!description) return { message: `Please describe the ${kind} offer.` } as const;
    if (promo.message) return { message: promo.message } as const;
    if (link.message) return { message: link.message } as const;
    return { values: { description, promoCode: promo.code, orderingUrl: link.url } } as const;
  }

  const actions: Actions = {
    /**
     * Edits one offer in the set. Offers already issued are untouched: a
     * guest's gift carries its own snapshot of this text.
     */
    saveOffer: async (event) => {
      const { rest, kind, formData, campaignId, templateId } = await offerEdit(event);
      if (!campaignId) {
        return fail(404, { message: `This restaurant has no ${kind} offer set up yet.` });
      }
      const parsed = offerFields(formData, kind);
      if ('message' in parsed) return fail(400, { message: parsed.message });

      const result = await saveAutomationTemplate(rest.id, campaignId, templateId, parsed.values);
      if (!result.ok) {
        return fail(OFFER_SET_STATUS[result.reason], {
          message: OFFER_SET_MESSAGES[result.reason](kind)
        });
      }
      return { saved: true as const };
    },

    /** Adds an offer to the set. Welcome only: the birthday present is one present. */
    addOffer: async (event) => {
      const { rest, kind, formData, campaignId } = await offerEdit(event);
      if (kind !== 'welcome') {
        return fail(400, { message: 'This automation sends one offer.' });
      }
      if (!campaignId) {
        return fail(404, { message: `This restaurant has no ${kind} offer set up yet.` });
      }
      const parsed = offerFields(formData, kind);
      if ('message' in parsed) return fail(400, { message: parsed.message });

      const result = await addAutomationTemplate(rest.id, campaignId, {
        label: AUTOMATION_COPY[kind].title,
        description: parsed.values.description,
        promoCode: parsed.values.promoCode,
        orderingUrl: parsed.values.orderingUrl ?? null
      });
      if (!result.ok) {
        return fail(OFFER_SET_STATUS[result.reason], {
          message: OFFER_SET_MESSAGES[result.reason](kind)
        });
      }
      return { added: true as const };
    },

    /**
     * Moves one offer up or down the set. The direction is posted, not the
     * position: a stale page can name a neighbour that has moved.
     */
    moveOffer: async (event) => {
      const { rest, kind, formData, campaignId, templateId } = await offerEdit(event);
      if (!campaignId) {
        return fail(404, { message: `This restaurant has no ${kind} offer set up yet.` });
      }
      const direction = formData.get('direction')?.toString();
      if (direction !== 'up' && direction !== 'down') {
        return fail(400, { message: 'That is not a direction.' });
      }

      const result = await moveAutomationTemplate(rest.id, campaignId, templateId, direction);
      if (!result.ok) {
        return fail(OFFER_SET_STATUS[result.reason], {
          message: OFFER_SET_MESSAGES[result.reason](kind)
        });
      }
      return { moved: true as const };
    },

    /** Retires an offer, never deletes: issued gifts point at it and its figures are its history. */
    retireOffer: async (event) => {
      const { rest, kind, campaignId, templateId } = await offerEdit(event);
      if (!campaignId) {
        return fail(404, { message: `This restaurant has no ${kind} offer set up yet.` });
      }

      const result = await retireAutomationTemplate(rest.id, campaignId, templateId);
      if (!result.ok) {
        return fail(OFFER_SET_STATUS[result.reason], {
          message: OFFER_SET_MESSAGES[result.reason](kind)
        });
      }
      return { retired: true as const };
    },

    /**
     * Puts a retired offer back at the end of the set, if there is room.
     * Welcome only: `activeBirthdayCampaigns` keeps the first per campaign.
     */
    restoreOffer: async (event) => {
      const { rest, kind, campaignId, templateId } = await offerEdit(event);
      if (kind !== 'welcome') {
        return fail(400, { message: 'This automation sends one offer.' });
      }
      if (!campaignId) {
        return fail(404, { message: `This restaurant has no ${kind} offer set up yet.` });
      }

      const result = await restoreAutomationTemplate(rest.id, campaignId, templateId);
      if (!result.ok) {
        return fail(OFFER_SET_STATUS[result.reason], {
          message: OFFER_SET_MESSAGES[result.reason](kind)
        });
      }
      return { restored: true as const };
    },

    /**
     * Turns the automation on or off. The new state is derived from the stored
     * row, never posted, so a stale page cannot flip it the wrong way.
     */
    toggle: async (event) => {
      const rest = await resolve(event);
      const kind = type(event);
      if (!AUTOMATION_COPY[kind].canSwitchOff) {
        return fail(400, { message: 'The welcome offer cannot be switched off.' });
      }

      const [row] = await db
        .select({ id: campaign.id, status: campaign.status })
        .from(campaign)
        .where(and(eq(campaign.restaurantId, rest.id), eq(campaign.type, kind)))
        .limit(1);
      if (!row) {
        return fail(404, { message: `This restaurant has no ${kind} offer set up yet.` });
      }

      const status = row.status === 'active' ? 'draft' : 'active';
      await db.update(campaign).set({ status }).where(eq(campaign.id, row.id));
      return { active: status === 'active' };
    },

    /** How many rewards one guest may earn. Referral only: no other campaign reads the column. */
    saveCap: async (event) => {
      const rest = await resolve(event);
      const kind = type(event);
      if (kind !== 'referral') {
        return fail(400, { capMessage: 'Only the referral programme has a reward limit.' });
      }
      const formData = await event.request.formData();
      const cap = Number((formData.get('cap')?.toString() ?? '').trim() || NaN);
      const problem = rewardCapProblem(cap);
      if (problem) return fail(400, { capMessage: problem });
      if (!(await setRewardCap(rest.id, cap))) {
        return fail(404, { capMessage: `This restaurant has no ${kind} offer set up yet.` });
      }
      return { capSaved: true as const };
    },

    // Three actions rather than one taking a column name: a posted field naming
    // the column is a field somebody can post something else in.
    toggleText: async (event) => {
      const rest = await resolve(event);
      const kind = type(event);
      const result = await toggleTexts(rest.id, kind, 'channels');
      if (!result.ok) {
        return fail(result.reason === 'missing' ? 404 : 409, {
          message: TOGGLE_MESSAGES[result.reason](kind)
        });
      }
      return { texts: result.texts };
    },

    // Refused where the stage does not exist rather than writing a column the
    // job never reads.
    toggleReminderText: async (event) => {
      const rest = await resolve(event);
      const kind = type(event);
      if (!AUTOMATION_COPY[kind].hasReminder) {
        return fail(400, { message: `The ${kind} offer sends no reminder.` });
      }
      const result = await toggleTexts(rest.id, kind, 'reminderChannels');
      if (!result.ok) {
        return fail(result.reason === 'missing' ? 404 : 409, {
          message: TOGGLE_MESSAGES[result.reason](kind)
        });
      }
      return { reminderTexts: result.texts };
    },

    toggleReviewText: async (event) => {
      const rest = await resolve(event);
      const kind = type(event);
      if (!AUTOMATION_COPY[kind].hasReview) {
        return fail(400, { message: 'Only the welcome offer sends review request texts.' });
      }
      const result = await toggleTexts(rest.id, kind, 'reviewChannels');
      if (!result.ok) {
        return fail(result.reason === 'missing' ? 404 : 409, {
          message: TOGGLE_MESSAGES[result.reason](kind)
        });
      }
      return { reviewTexts: result.texts };
    }
  };
  return actions;
}
