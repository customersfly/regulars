import { error, fail, type Actions, type RequestEvent } from '@sveltejs/kit';
import { and, count, eq, gt, gte, isNotNull, isNull, lte, notExists, sql } from 'drizzle-orm';
import { previewAutomation } from './automation-preview';
import { automationStats } from './campaign-stats';
import { localToday } from './dashboard-history';
import { db } from './db';
import { campaign, customer, message, offer } from './db/schema';
import {
  AUTOMATION_TYPES,
  PARTNER_TYPE,
  ensureCampaign,
  findCampaign,
  findPartnerCampaign,
  savePartnerCampaign,
  type AutomationCampaign,
  type AutomationType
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
  /** The restaurant's slug — a sign's page prints its own `/{slug}/vip/{key}` URL. */
  slug: string;
  timezone: string;
  pausedAt: Date | null;
  googleReviewUrl: string | null;
  redemption: string;
}>;

/** What every campaign page below is given about the restaurant it belongs to. */
type PageRestaurant = {
  id: string;
  slug: string;
  timezone: string;
  pausedAt: Date | null;
  googleReviewUrl: string | null;
  redemption: string;
};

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
   * What switching this campaign off costs, in the dialog that asks.
   *
   * Per campaign because the answers differ in kind: a birthday offer switched
   * off means guests get nothing on the day and nobody is told, while a
   * partner sign switched off keeps working as a sign — the guest who scans it
   * lands on the ordinary signup page and gets the welcome offer. One sentence
   * covering both said the wrong thing about one of them.
   */
  offWarning: string;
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
    // Never rendered — the welcome offer has no off switch — but the field is
    // required rather than optional so a new campaign kind cannot forget it.
    offWarning: 'The welcome offer cannot be switched off.',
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
    offWarning:
      'Guests who qualify from now on get nothing, and nobody is told. Offers already sent keep working. You can turn it back on whenever you like.',
    hasReminder: stageFollows('reminder', 'birthday'),
    hasReview: stageFollows('review-request', 'birthday'),
    emailAudience: 'Emailed to guests who gave you their birthday, on the day itself.'
  }
};

/**
 * How one partner sign introduces itself, in the guest's terms.
 *
 * Built per sign rather than held in a record, because the copy is written
 * around the partner's own name — the whole point of a sign's page is that an
 * owner reading it knows which window it hangs in. Everything else it shares
 * with the welcome offer, which is what it is (decisions.md §52).
 */
export function partnerCopy(name: string): AutomationCopy {
  return {
    title: name,
    subtitle: `Sent the moment a guest joins from the sign at ${name}.`,
    placeholder: 'A free coffee on your next visit',
    // Unlike the welcome offer, a sign can be switched off: a partnership ends
    // long before the sign comes out of the window.
    canSwitchOff: true,
    offWarning: `The sign keeps working — guests who scan it land on your ordinary signup page and get your welcome offer instead. Offers already sent keep working, and you can turn it back on whenever you like.`,
    hasReminder: stageFollows('reminder', PARTNER_TYPE),
    hasReview: stageFollows('review-request', PARTNER_TYPE),
    emailAudience: `Every guest who joins from the sign at ${name} is emailed this.`
  };
}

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
async function ownMessageAudience(
  restaurantId: string,
  type: AutomationType | typeof PARTNER_TYPE,
  campaignId: string
): Promise<string> {
  if (type === PARTNER_TYPE) {
    // Bounded by this sign's own recent traffic, not the restaurant's: an
    // owner deciding whether to text from one window wants that window's
    // number. Counted off the sign's offers, since every one of them was
    // issued to a guest who joined through it.
    const [row] = await db
      .select({ n: count() })
      .from(offer)
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .where(
        and(
          eq(offer.campaignId, campaignId),
          gte(offer.issuedAt, sql`now() - interval '30 days'`),
          isNotNull(customer.smsConsentAt),
          isNull(customer.smsOptedOutAt)
        )
      );
    const n = Number(row?.n ?? 0);
    return `Guests already on your list are not texted by this — it goes out as people join from this sign. ${NUM.format(n)} joined through it in the last 30 days and agreed to texts, so that is roughly the month ahead.`;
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

/**
 * Everything one campaign's own page draws, given the campaign already
 * resolved and the copy it introduces itself with.
 *
 * Split out when partner signs arrived: an automation is found by its type and
 * a sign by its key, but from there the page is the same page — the same
 * preview of every message, the same figures, the same three audience
 * sentences in front of the same three switches. Keeping one body is what
 * stops the two drifting into two pages that merely look alike.
 */
async function campaignPageData(
  rest: PageRestaurant,
  type: AutomationType | typeof PARTNER_TYPE,
  found: AutomationCampaign,
  copy: AutomationCopy,
  origin: string,
  partnerName?: string
) {
  const [preview, stats, ownAudience, reminderAudienceText, reviewAudienceText] = await Promise.all(
    [
      previewAutomation(rest.id, type, found, origin, partnerName),
      automationStats({
        campaignId: found.campaignId,
        timezone: rest.timezone,
        redemption: rest.redemption
      }),
      ownMessageAudience(rest.id, type, found.campaignId),
      // The switches on this page reach different people, and two of them
      // reach guests who are already on the list. Each gets its own answer.
      copy.hasReminder ? reminderAudience(found.campaignId) : Promise.resolve(null),
      copy.hasReview
        ? reviewAudience(found.campaignId, Boolean(rest.googleReviewUrl))
        : Promise.resolve(null)
    ]
  );

  return {
    type,
    copy,
    description: found.description,
    promoCode: found.promoCode,
    orderingUrl: found.orderingUrl,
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

/** One always-on automation's page, found by the type in its URL. */
export async function automationPageData(rest: PageRestaurant, type: AutomationType, origin: string) {
  const found = await findCampaign(rest.id, type);
  // Nothing to show. A restaurant provisioned before this automation existed
  // has no row until the admin form's self-heal runs, and a page that saved
  // into the void would be worse than saying so.
  if (!found) {
    error(404, `This restaurant has no ${type} offer set up yet.`);
  }
  return campaignPageData(rest, type, found, AUTOMATION_COPY[type], origin);
}

/**
 * One partner sign's page, found by the key in its URL.
 *
 * Carries two things an automation's page has no use for: the sign's own
 * signup URL, which is what an owner reprints a code from, and its key, which
 * every action on the page posts back to.
 */
export async function partnerPageData(rest: PageRestaurant, key: string, origin: string) {
  const found = await findPartnerCampaign(rest.id, key);
  if (!found) error(404, 'There is no partner sign with that name.');
  const data = await campaignPageData(
    rest,
    PARTNER_TYPE,
    found,
    partnerCopy(found.name),
    origin,
    found.name
  );
  return {
    ...data,
    key: found.key,
    name: found.name,
    signupUrl: `${origin}/${rest.slug}/vip/${found.key}`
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

/**
 * Which campaign an action is about: this restaurant's campaign of a type, and
 * — for a partner sign, of which there are many — the key naming one of them.
 *
 * A pair rather than a resolved id because both halves come from the route: the
 * type from which factory built the action, the key from the path. Nothing here
 * is read from the posted body, which is what keeps a form from naming a
 * campaign the URL does not.
 */
interface CampaignTarget {
  restaurantId: string;
  type: AutomationType | typeof PARTNER_TYPE;
  /** Set for a partner sign, absent for the two automations. */
  key?: string;
}

/** The `where` every action's lookup shares. */
const targets = (target: CampaignTarget) =>
  and(
    eq(campaign.restaurantId, target.restaurantId),
    eq(campaign.type, target.type),
    ...(target.key ? [eq(campaign.key, target.key)] : [])
  );

async function toggleTexts(
  target: CampaignTarget,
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
    .where(targets(target))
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
const TOGGLE_MESSAGES: Record<
  'missing' | 'text-only',
  (type: AutomationType | typeof PARTNER_TYPE) => string
> = {
  missing: (type) =>
    type === PARTNER_TYPE
      ? 'There is no partner sign with that name.'
      : `This restaurant has no ${type} offer set up yet.`,
  'text-only': () =>
    'This campaign is set to send by text only, so this switch cannot turn texts off — that would leave it with no way to reach anyone. Change its channels first.'
};

export interface AutomationRouteContext {
  /** Whose restaurant this is — `params.id` for admin, the session for owners. */
  resolve: Resolve;
  /** Which automation this page is about, from the route and never the body. */
  type: (event: RequestEvent) => AutomationType;
}

/** Whose restaurant, and which of its campaigns, an action is about. */
interface CampaignRouteContext {
  resolve: Resolve;
  /**
   * The campaign this page is about, read from the **route**. A posted field
   * naming it would be a field somebody can post something else in.
   */
  target: (event: RequestEvent, restaurantId: string) => CampaignTarget;
  /** How that campaign introduces itself — the flags decide which posts are accepted. */
  copy: (event: RequestEvent) => Promise<AutomationCopy> | AutomationCopy;
  /** Writes the offer's text. Automations upsert; a sign updates its own template. */
  save: (
    event: RequestEvent,
    restaurantId: string,
    values: { description: string; promoCode: string | null; orderingUrl?: string | null }
  ) => Promise<boolean>;
  /** What the offer is called in a validation message: "the welcome offer". */
  noun: (event: RequestEvent) => string;
}

/**
 * Every action a campaign's own page exposes — an automation's or a partner
 * sign's.
 *
 * One body for both, because the page is one page: the same three switches over
 * the same three columns, the same wording form, the same on/off. Only *which
 * row* differs, and that is what `target` answers. Two copies of this were the
 * alternative, and the three-column toggle logic is exactly the kind of thing
 * that would then be fixed in one of them.
 */
function campaignActions({ resolve, target, copy, save, noun }: CampaignRouteContext) {
  const actions: Actions = {
    /**
     * The offer's text and its optional checkout promo code.
     *
     * An automation goes through `ensureCampaign` rather than updating the
     * template directly: it is the one writer of those two rows, it is
     * idempotent, and it survives a concurrent create without a transaction
     * (neon-http has none). A sign is never upserted into existence — an admin
     * creates it — so it writes its own template through `savePartnerCampaign`.
     *
     * The promo code is passed explicitly, cleared included: this form shows
     * the field, so an emptied box genuinely means "no code" — unlike the
     * admin restaurant form, which never mentions it and must leave it alone.
     * `ensureCampaign` never writes `status` on an existing row, so editing a
     * draft's wording cannot switch the automation on by accident.
     */
    save: async (event) => {
      const rest = await resolve(event);
      const formData = await event.request.formData();
      const description = (formData.get('description')?.toString() ?? '').trim();
      const promo = parsePromoCode(formData.get('promoCode')?.toString() ?? '');
      // A missing field and an emptied one are different answers. The page
      // renders the Link field only where the restaurant has an online door,
      // so a counter restaurant's save carries no field at all — and turning
      // that into null would wipe a link the owner set before the mode
      // changed, silently, from a page that never showed it. Absent means
      // "leave it"; present and empty means "back to the ordering page".
      const link = formData.has('orderingUrl')
        ? parseOfferLink(formData.get('orderingUrl')?.toString() ?? '')
        : { url: undefined, message: null };
      // The admin form's wording, deliberately, so the two ways of editing the
      // same text cannot start disagreeing about what is wrong with it.
      if (!description) {
        return fail(400, { message: `Please describe the ${noun(event)}.` });
      }
      if (promo.message) return fail(400, { message: promo.message });
      if (link.message) return fail(400, { message: link.message });

      const saved = await save(event, rest.id, {
        description,
        promoCode: promo.code,
        orderingUrl: link.url
      });
      if (!saved) {
        return fail(404, { message: TOGGLE_MESSAGES.missing(target(event, rest.id).type) });
      }
      return { saved: true as const };
    },

    /**
     * Turns the campaign on or off, following `togglePause`'s shape: the new
     * state is derived from the stored row, never posted, so a stale page
     * cannot flip it the wrong way — and so the confirmation dialog in front of
     * it is a courtesy to the owner rather than part of the contract.
     */
    toggle: async (event) => {
      const rest = await resolve(event);
      const which = target(event, rest.id);
      if (!(await copy(event)).canSwitchOff) {
        return fail(400, { message: 'The welcome offer cannot be switched off.' });
      }

      const [row] = await db
        .select({ id: campaign.id, status: campaign.status })
        .from(campaign)
        .where(targets(which))
        .limit(1);
      if (!row) return fail(404, { message: TOGGLE_MESSAGES.missing(which.type) });

      const status = row.status === 'active' ? 'draft' : 'active';
      await db.update(campaign).set({ status }).where(eq(campaign.id, row.id));
      return { active: status === 'active' };
    },

    // Three actions rather than one taking a column name from the form: they
    // mean different things, and a posted field naming which column to write
    // is a field somebody can post something else in.
    toggleText: async (event) => {
      const rest = await resolve(event);
      const which = target(event, rest.id);
      const result = await toggleTexts(which, 'channels');
      if (!result.ok) {
        return fail(result.reason === 'missing' ? 404 : 409, {
          message: TOGGLE_MESSAGES[result.reason](which.type)
        });
      }
      return { texts: result.texts };
    },

    // Both stage toggles are refused where the copy says the stage does not
    // exist, rather than quietly writing a column that means nothing on that
    // row — the same flags that decide which switches the page renders.
    toggleReminderText: async (event) => {
      const rest = await resolve(event);
      const which = target(event, rest.id);
      if (!(await copy(event)).hasReminder) {
        return fail(400, { message: `The ${noun(event)} sends no reminder.` });
      }
      const result = await toggleTexts(which, 'reminderChannels');
      if (!result.ok) {
        return fail(result.reason === 'missing' ? 404 : 409, {
          message: TOGGLE_MESSAGES[result.reason](which.type)
        });
      }
      return { reminderTexts: result.texts };
    },

    toggleReviewText: async (event) => {
      const rest = await resolve(event);
      const which = target(event, rest.id);
      if (!(await copy(event)).hasReview) {
        return fail(400, { message: `The ${noun(event)} sends no review request.` });
      }
      const result = await toggleTexts(which, 'reviewChannels');
      if (!result.ok) {
        return fail(result.reason === 'missing' ? 404 : 409, {
          message: TOGGLE_MESSAGES[result.reason](which.type)
        });
      }
      return { reviewTexts: result.texts };
    }
  };
  return actions;
}

/** Every action an automation page exposes. */
export function automationActions({ resolve, type }: AutomationRouteContext) {
  return campaignActions({
    resolve,
    target: (event, restaurantId) => ({ restaurantId, type: type(event) }),
    copy: (event) => AUTOMATION_COPY[type(event)],
    noun: (event) => `${type(event)} offer`,
    save: async (event, restaurantId, values) => {
      await ensureCampaign(restaurantId, type(event), values);
      return true;
    }
  });
}

/** Every action a partner sign's page exposes, keyed on the sign in its URL. */
export function partnerActions({
  resolve,
  key
}: {
  resolve: Resolve;
  /** The sign's URL segment, from the route. */
  key: (event: RequestEvent) => string;
}) {
  return campaignActions({
    resolve,
    target: (event, restaurantId) => ({
      restaurantId,
      type: PARTNER_TYPE,
      key: key(event)
    }),
    // Read rather than held: the copy is written around the partner's name,
    // which lives on the row. One extra lookup per post, on a page whose posts
    // are a handful a month.
    copy: async (event) => {
      const rest = await resolve(event);
      const found = await findPartnerCampaign(rest.id, key(event));
      if (!found) error(404, 'There is no partner sign with that name.');
      return partnerCopy(found.name);
    },
    noun: () => 'offer for this sign',
    save: (event, restaurantId, values) =>
      savePartnerCampaign(restaurantId, key(event), values)
  });
}
