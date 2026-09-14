import { error, fail, type Actions, type RequestEvent } from '@sveltejs/kit';
import { and, count, eq, gt, gte, isNotNull, isNull, lte, notExists, sql } from 'drizzle-orm';
import { previewAutomation } from './automation-preview';
import { automationStats, offerStats } from './campaign-stats';
import { localToday } from './dashboard-history';
import { db } from './db';
import { campaign, customer, message, offer } from './db/schema';
import {
  AUTOMATION_TYPES,
  MAX_WELCOME_OFFERS,
  addAutomationTemplate,
  automationTemplates,
  findCampaign,
  findCampaignRow,
  moveAutomationTemplate,
  restoreAutomationTemplate,
  retireAutomationTemplate,
  saveAutomationTemplate,
  type AutomationType,
  type OfferSetFailure
} from './offers';
import { engaged, engagedAt, sendsSms, smsEligible, unengaged } from './sending';
import { parseOfferLink, parsePromoCode } from './validation';
// The reminder and review windows, from the job that selects on them — see the
// note on `windows` for why the campaigns page must not compute its own.
// `stageFollows` for the same reason: which stages an automation has is the
// sender's policy, and the page derives its switches from it rather than
// keeping a mirror in sync by hand.
import { stageFollows, windows } from './sequence';

/**
 * The load function and actions behind one automation's own page.
 *
 * `/dashboard/[slug]/campaigns/automations/[type]`, which an admin opens for
 * any restaurant through the same guard (decisions.md §38). It had an admin
 * twin at `/admin/restaurants/[id]/campaigns/automations/[type]` until that
 * decision made the second URL redundant; the `resolve` seam it was built
 * around stays, since a POST runs no parent load and the resolver is the whole
 * authorization in front of these actions. Everything else lives here,
 * following `broadcast-routes.ts`.
 *
 * These actions used to hang off `broadcastActions`, back when the automations
 * were two bordered rows on the campaigns list. They moved with the UI: the
 * list page no longer edits anything, so leaving six actions reachable on it
 * would be six posts nothing on the page makes.
 */

type Resolve = (event: RequestEvent) => Promise<{
  id: string;
  timezone: string;
  pausedAt: Date | null;
  googleReviewUrl: string | null;
  redemption: string;
}>;

/**
 * The type in the URL, or a 404.
 *
 * Validated against `AUTOMATION_TYPES` rather than cast, because the segment is
 * attacker-controlled and it reaches a `campaign.type` comparison. An unknown
 * value would otherwise match no row and render an empty page that looks like
 * a provisioning problem.
 */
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
  /**
   * Which follow-up stages this campaign's offers get — derived from
   * `STAGE_CAMPAIGN_TYPES` via `stageFollows`, never written by hand. The
   * flags decide which switches the page renders and which toggle posts it
   * accepts, and the constant decides which offers the job selects; computing
   * one from the other is what keeps a policy change from leaving the page
   * advertising a stage the sender no longer runs. They stay materialized
   * here because the copy object is what the payload serializes to the
   * component.
   */
  hasReminder: boolean;
  hasReview: boolean;
  /**
   * Who gets the email, in this campaign's own terms.
   *
   * Per-campaign because the honest answer differs and the generic one was
   * wrong: "every guest on your list has one" is true of the welcome offer and
   * false of the birthday offer, which reaches only the guests who gave a
   * birthday, on the day.
   */
  emailAudience: string;
}

/** How each automation introduces itself, in the guest's terms. */
export const AUTOMATION_COPY: Record<AutomationType, AutomationCopy> = {
  welcome: {
    title: 'Welcome offer',
    subtitle: 'Sent the moment a guest joins your VIP list.',
    placeholder: 'A free tiramisù on your next visit',
    // A restaurant that stopped sending this would take signups and silently
    // give nothing back, which is not a state worth offering.
    canSwitchOff: false,
    // The reminder and the review request hang off this campaign rather than
    // owning one (decisions.md §6), which is why it has more text switches.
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
  }
};

/**
 * What turning this automation's texts on would actually reach, in words.
 *
 * **Not the size of the SMS list.** That was the first version and it was
 * wrong in the direction that matters: the dialog said "Start texting 256
 * guests?" for switches that text none of them. The welcome text goes out at
 * signup, so it reaches nobody already on the list and only guests who join
 * later; the reminder and review request reach guests as they arrive at those
 * stages; and the birthday text reaches only the guests whose birthday falls on
 * the day the job runs. A figure that overstates a spending decision by the
 * whole list is worse than no figure.
 *
 * So each switch is given the number that genuinely bounds it, and says what
 * the number is.
 */
async function ownMessageAudience(restaurantId: string, type: AutomationType): Promise<string> {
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

  // Welcome and its sequence are both driven by new signups, so the honest
  // bound is the recent joining rate rather than the standing list.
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
  return `Guests already on your list are not texted by this — it goes out as people join. ${NUM.format(n)} joined in the last 30 days and agreed to texts, so that is roughly the month ahead.`;
}

/**
 * The job's own predicate, narrowed to one stage: an SMS row for it does not
 * exist yet. Shared by both audience counts below.
 */
function owedSmsFor(kind: 'reminder' | 'review-request') {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(message)
      .where(and(eq(message.offerId, offer.id), eq(message.kind, kind), eq(message.channel, 'sms')))
  );
}

/**
 * What turning the **reminder** texts on would reach — which is not the same
 * question as the welcome switch, and has the opposite answer.
 *
 * The welcome text fires at signup, so switching it on reaches nobody already
 * on the list. The reminder does not fire at signup: the hourly job selects
 * offers already sitting inside its window and sends whichever leg is still
 * owed (`stillOwed` treats a missing SMS row as owed the moment
 * `reminderChannels` allows it). So the instant this column flips, every guest
 * already four to seven days into an offer whose link they never used is owed
 * a text — and the next pass at :07 sends it.
 *
 * Reusing the welcome switch's copy here told the owner the exact opposite of
 * that, in a dialog whose whole job is to price the click.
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
    return 'Nobody is currently inside the reminder window, so nothing goes out immediately — but guests reaching it from now on will be texted as well as emailed.';
  }
  return `${NUM.format(waiting)} guest${waiting === 1 ? ' is' : 's are'} already inside the reminder window and would be texted on the next hourly run — not just guests from here on. Everyone reaching it afterwards is texted too.`;
}

/**
 * What turning the **review request** texts on would reach.
 *
 * Mostly guests from here on — the request follows a guest's click on their
 * ordering link by a day or two (decisions.md §29) — but not only: with texts
 * off, no SMS row is written, so every guest whose click is already inside the
 * window is owed a text the moment the column flips, and the pass at :07 will
 * send it. Understating that is the direction that costs money.
 */
async function reviewAudience(campaignId: string, hasReviewLink: boolean): Promise<string> {
  // A review request needs somewhere to send the guest, and `canRequestReview`
  // refuses every send — inline and backstop — without a Google review link.
  // The switch still renders, so its dialog must not promise sends the system
  // will never make: the preview panel already marks the stage unsendable, and
  // this sentence has to agree with it rather than price a click that buys
  // nothing. The owner cannot fix it from this page either — the link is an
  // admin field.
  if (!hasReviewLink) {
    return 'This restaurant has no Google review link yet, so there is nowhere to send guests and no review text goes out — on this switch or off it — until an admin adds one.';
  }

  const { reviewFrom, reviewTo } = windows(new Date());
  const [row] = await db
    .select({ n: count() })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .where(
      and(
        eq(offer.campaignId, campaignId),
        engaged(),
        gt(engagedAt(), reviewFrom),
        lte(engagedAt(), reviewTo),
        smsEligible(),
        owedSmsFor('review-request')
      )
    );

  const waiting = Number(row?.n ?? 0);
  if (waiting === 0) {
    return 'Nobody is currently owed a review text, so nothing goes out immediately — from here on, the text follows a day or two after a guest uses their gift, online or in store.';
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
  // Nothing to show. A restaurant provisioned before this automation existed
  // has no row until the admin form's self-heal runs, and a page that saved
  // into the void would be worse than saying so.
  if (!found) {
    error(404, `This restaurant has no ${type} offer set up yet.`);
  }

  const scope = {
    campaignId: found.campaignId,
    timezone: rest.timezone,
    redemption: rest.redemption
  };
  const [preview, stats, offers, retired, ownAudience, reminderAudienceText, reviewAudienceText] =
    await Promise.all([
      previewAutomation(rest.id, type, found, origin),
      automationStats(scope),
      // How each offer in the set is doing, and the retired ones the owner can
      // put back. Both only mean anything where a set is plural, but they are
      // fetched for either type: the birthday page draws its one offer through
      // the same list, so there is one shape of "the offers" rather than two.
      offerStats(scope),
      automationTemplates(found.campaignId, { includeRetired: true }),
      ownMessageAudience(rest.id, type),
      // The switches on this page reach different people, and two of them
      // reach guests who are already on the list. Each gets its own answer.
      AUTOMATION_COPY[type].hasReminder
        ? reminderAudience(found.campaignId)
        : Promise.resolve(null),
      AUTOMATION_COPY[type].hasReview
        ? reviewAudience(found.campaignId, Boolean(rest.googleReviewUrl))
        : Promise.resolve(null)
    ]);

  return {
    type,
    copy: AUTOMATION_COPY[type],
    /**
     * The offers this automation issues, in the set's own order, and the
     * retired ones underneath.
     *
     * A *set*, because a welcome offer hands a guest every active one at once
     * (decisions.md §52). The scalar `description`/`promoCode`/`orderingUrl`
     * this page carried are gone with it: there is no one offer to name any
     * more, and a page that showed the first as though it were the offer is
     * how an owner would come to believe they had edited all of them.
     */
    offers: found.offers,
    retired: retired.filter((t) => t.retiredAt !== null),
    /** The same figures as the tiles, per offer. */
    offerStats: offers,
    maxOffers: MAX_WELCOME_OFFERS,
    /**
     * Whether "Add an offer" is drawn. The birthday present is one present —
     * the cap on that set is policy rather than schema, applied here and in
     * the action.
     */
    canAddOffer: type === 'welcome' && found.offers.length < MAX_WELCOME_OFFERS,
    /**
     * Whether this automation may send more than one offer at all.
     *
     * The same policy `canAddOffer` and the `addOffer` action apply, sent once
     * so the page draws "The offers" and its reordering controls from the same
     * fact rather than inferring it from how many offers happen to exist.
     */
    plural: type === 'welcome',
    status: found.status,
    // A paused restaurant sends nothing at all — `canEmail` and `canSms` both
    // gate on it — so a page reading "Active" over a full set of previews would
    // be telling the owner their guests are getting mail that is not going out.
    paused: rest.pausedAt !== null,
    // The columns themselves, not a "does it text?" boolean.
    //
    // `channels` holds three values and the page has to render all three. A
    // boolean collapsed 'sms' into "texts: true", and the page drew that as
    // "Email and text" over a campaign that sends no email at all — while a
    // hardcoded row underneath it announced email was on regardless. Both
    // halves of the answer come from the same column, so both are sent.
    channels: found.channels,
    // Meaningful exactly where the copy flags say the stage exists — the page
    // renders each switch behind its flag, so a birthday page never shows the
    // review column it carries but the job never reads.
    reminderChannels: found.reminderChannels,
    reviewChannels: found.reviewChannels,
    preview,
    stats,
    // Which doors this restaurant's links have, so the panel draws the
    // redemption figures only where a guest could produce one.
    redemption: rest.redemption,
    reminderAudience: reminderAudienceText,
    reviewAudience: reviewAudienceText,
    smsAudience: ownAudience,
    // The day the chart's buckets end on, in the restaurant's zone. Decided
    // here rather than from the browser's clock: an owner in Denver looking at
    // a New York restaurant must see New York's days, and `new Date()` in the
    // component would shift every bucket by one.
    today: localToday(rest.timezone),
    timezone: rest.timezone
  };
}

/**
 * Flips one automation's texts on or off, by moving the named column between
 * 'email' and 'both'.
 *
 * Three columns rather than one because the questions differ: `channels`
 * governs the campaign's own message — the welcome offer, the birthday offer —
 * while `reminderChannels` and `reviewChannels` govern the follow-up stages,
 * which hang off the issuing campaign rather than owning one (decisions.md
 * §6). Turning welcome texts on must not silently start texting reminders four
 * days later, and turning reminder texts off must not silence the review
 * request a redemption just earned.
 *
 * Never creates a row. Provisioning creates these and the admin form heals
 * them, so a missing one is worth saying out loud rather than conjuring here.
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
  // The column holds three values and this switch flips exactly one of them:
  // the text half. From 'sms' — a text-only automation, a state no UI writes
  // but the column's domain allows — turning texts off would leave no channel
  // at all, and mapping it to 'email' would switch on a channel nobody asked
  // for in the same click. So the flip is refused.
  //
  // Refused *out loud*, as a failure. Returning the unchanged value read as
  // success to the caller, so the page toasted "switched off" over a campaign
  // that was still texting — the switch snapped back and the message said
  // otherwise. A refusal the UI cannot tell from a success is worse than the
  // state it was protecting.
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
    'This campaign is set to send by text only, so this switch cannot turn texts off — that would leave it with no way to reach anyone. Change its channels first.'
};

export interface AutomationRouteContext {
  /** Whose restaurant this is — `params.id` for admin, the session for owners. */
  resolve: Resolve;
  /** Which automation this page is about, from the route and never the body. */
  type: (event: RequestEvent) => AutomationType;
}

/** What a refused edit to the offer set tells the owner. */
const OFFER_SET_MESSAGES: Record<OfferSetFailure, (type: AutomationType) => string> = {
  missing: () => 'That offer is no longer here — reload the page.',
  cap: (type) =>
    `You can send up to ${MAX_WELCOME_OFFERS} ${type} offers at once. Retire one to make room.`,
  last: (type) =>
    `The ${type} offer needs at least one offer to send. Add another before retiring this one.`
};

const OFFER_SET_STATUS: Record<OfferSetFailure, number> = { missing: 404, cap: 400, last: 400 };

/** Every action an automation page exposes. */
export function automationActions({ resolve, type }: AutomationRouteContext) {
  /**
   * The campaign this page is about, and the offer named by the form.
   *
   * The template id arrives from a hidden input, so it is never trusted: every
   * writer in `offers.ts` scopes its WHERE by restaurant *and* campaign, and
   * this hands them both. An id from another restaurant's page matches nothing
   * rather than being looked up and then checked.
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
   * The three fields an offer carries, validated.
   *
   * A missing Link field and an emptied one are different answers. The page
   * renders it only where the restaurant has an online door, so a counter
   * restaurant's save carries no field at all — and turning that into null
   * would wipe a link the owner set before the mode changed, silently, from a
   * page that never showed it. Absent means "leave it"; present and empty means
   * "back to the ordering page".
   *
   * The wording is the admin form's, deliberately, so the two ways of editing
   * the same text cannot start disagreeing about what is wrong with it.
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
     * Edits one offer in the set: its text, its optional checkout code, and
     * where its online door lands.
     *
     * Named rather than implied, which is the change a set forces: this page
     * used to have one Save that meant "the offer", and it went through
     * `ensureCampaign`. That helper still exists and still writes the *first*
     * offer for the admin form and provisioning, but an owner editing their
     * third offer has to say which one.
     *
     * Offers already issued are untouched: a guest's gift carries its own
     * snapshot of this text.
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

    /**
     * Adds an offer to the set.
     *
     * Welcome only. The birthday present is one present — its page draws no Add
     * button, and this is what makes that a rule rather than a missing control.
     */
    addOffer: async (event) => {
      const { rest, kind, formData, campaignId } = await offerEdit(event);
      if (kind !== 'welcome') {
        return fail(400, { message: 'The birthday offer sends one offer.' });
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
     * Moves one offer up or down the set.
     *
     * The direction is posted and the position is not: a stale page can name a
     * neighbour that has moved, and "up" still means up.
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

    /**
     * Retires an offer: it stops going out to new guests and keeps its figures.
     *
     * Never a delete — the gifts already issued from it point at it, and the
     * per-offer numbers on this page are its history (`retireAutomationTemplate`).
     */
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
     *
     * Welcome only, like `addOffer` and for the same reason: a birthday present
     * is one present, and a second active birthday offer is one the job would
     * silently drop (`activeBirthdayCampaigns` keeps the first per campaign).
     * The page draws no Restore for it either; this is what makes that a rule.
     */
    restoreOffer: async (event) => {
      const { rest, kind, campaignId, templateId } = await offerEdit(event);
      if (kind !== 'welcome') {
        return fail(400, { message: 'The birthday offer sends one offer.' });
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
     * Turns the automation on or off, following `togglePause`'s shape: the new
     * state is derived from the stored row, never posted, so a stale page
     * cannot flip it the wrong way — and so the confirmation dialog in front of
     * it is a courtesy to the owner rather than part of the contract.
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

    // Three actions rather than one taking a column name from the form: they
    // mean different things, and a posted field naming which column to write
    // is a field somebody can post something else in.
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

    // Both stage toggles are refused where the copy says the stage does not
    // exist, rather than quietly writing a column that means nothing on that
    // row — the same flags that decide which switches the page renders.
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
