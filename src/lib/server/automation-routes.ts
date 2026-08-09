import { error, fail, type Actions, type RequestEvent } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { previewAutomation } from './automation-preview';
import { countRecipients } from './broadcasts';
import { automationStats } from './campaign-stats';
import { localToday } from './dashboard-history';
import { db } from './db';
import { campaign } from './db/schema';
import {
  AUTOMATION_TYPES,
  ensureCampaign,
  findCampaign,
  type AutomationType
} from './offers';
import { sendsSms } from './sending';

/**
 * The load function and actions behind one automation's own page.
 *
 * `/admin/restaurants/[id]/campaigns/automations/[type]` and
 * `/dashboard/[slug]/campaigns/automations/[type]` differ in exactly one thing:
 * where the restaurant id comes from. Everything else lives here, following
 * `broadcast-routes.ts` — the two surfaces cannot drift into disagreeing about
 * what an owner may switch on.
 *
 * These actions used to hang off `broadcastActions`, back when the automations
 * were two bordered rows on the campaigns list. They moved with the UI: the
 * list page no longer edits anything, so leaving six actions reachable on it
 * would be six posts nothing on the page makes.
 */

type Resolve = (
  event: RequestEvent
) => Promise<{ id: string; timezone: string; avgCheckCents: number }>;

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
  /** Whether it owns the reminder and review-request stages. */
  hasSequence: boolean;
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
    // owning one (decisions.md §6), which is why it has a second text switch.
    hasSequence: true
  },
  birthday: {
    title: 'Birthday offer',
    subtitle: "Sent on a guest's birthday, in the morning.",
    placeholder: 'A free dessert to celebrate your birthday',
    canSwitchOff: true,
    hasSequence: false
  }
};

export async function automationPageData(
  rest: { id: string; timezone: string; avgCheckCents: number },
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

  const [preview, stats, smsRecipients] = await Promise.all([
    previewAutomation(rest.id, type, origin),
    automationStats({
      campaignId: found.campaignId,
      timezone: rest.timezone,
      avgCheckCents: rest.avgCheckCents
    }),
    // The number the "turn texts on" dialog puts in front of the owner before
    // they start spending. Counted by `countRecipients`, which owns the
    // reachable-on-this-channel predicate, rather than by a second copy of it
    // that could come to disagree with what a send actually reaches.
    countRecipients(rest.id, { channels: 'sms' })
  ]);

  return {
    type,
    copy: AUTOMATION_COPY[type],
    description: found.description,
    status: found.status,
    texts: sendsSms(found.channels),
    // Only the welcome campaign's is meaningful — the reminder and
    // review-request stages hang off it — so the birthday page never shows it.
    sequenceTexts: sendsSms(found.sequenceChannels),
    preview,
    stats,
    // Whether an average check is set at all decides how the revenue figure is
    // labelled: without one, "estimated" is a promise the number cannot keep —
    // it is only the checks somebody typed in.
    avgCheckCents: rest.avgCheckCents,
    smsRecipients,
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
 * Two columns rather than one because the questions differ: `channels` governs
 * the campaign's own message — the welcome offer, the birthday offer — and
 * `sequenceChannels` governs the reminder and review-request stages, which hang
 * off the welcome campaign rather than owning one (decisions.md §6). Turning
 * welcome texts on must not silently start texting reminders four days later.
 *
 * Never creates a row. Provisioning creates these and the admin form heals
 * them, so a missing one is worth saying out loud rather than conjuring here.
 */
async function toggleTexts(
  restaurantId: string,
  type: AutomationType,
  column: 'channels' | 'sequenceChannels'
) {
  const [row] = await db
    .select({ id: campaign.id, channels: campaign.channels, sequence: campaign.sequenceChannels })
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, type)))
    .limit(1);
  if (!row) return null;

  const current = column === 'channels' ? row.channels : row.sequence;
  // The column holds three values and this switch flips exactly one of them:
  // the text half. From 'sms' — a text-only automation, a state no UI writes
  // but the column's domain allows — turning texts off would leave no channel
  // at all, and mapping it to 'email' would switch on a channel nobody asked
  // for in the same click. So the flip is refused: the value somebody set
  // deliberately is undone the same way it was set, not by a toggle that
  // means something else.
  if (current === 'sms') return current;
  const next = sendsSms(current) ? 'email' : 'both';
  await db
    .update(campaign)
    .set(column === 'channels' ? { channels: next } : { sequenceChannels: next })
    .where(eq(campaign.id, row.id));
  return next;
}

export interface AutomationRouteContext {
  /** Whose restaurant this is — `params.id` for admin, the session for owners. */
  resolve: Resolve;
  /** Which automation this page is about, from the route and never the body. */
  type: (event: RequestEvent) => AutomationType;
}

/** Every action an automation page exposes. */
export function automationActions({ resolve, type }: AutomationRouteContext) {
  const actions: Actions = {
    /**
     * The offer's text.
     *
     * Goes through `ensureCampaign` rather than updating the template directly:
     * it is the one writer of these two rows, it is idempotent, and it survives
     * a concurrent create without a transaction (neon-http has none). The
     * admin's restaurant form calls exactly the same helper.
     *
     * Only `description` is passed. `ensureCampaign` treats an absent
     * `expiryDays` as "leave it alone" — spelling it out as `null` would
     * silently reset how long every future offer lasts. It never writes
     * `status` on an existing row either, so editing the wording of a draft
     * cannot switch the automation on by accident.
     */
    save: async (event) => {
      const rest = await resolve(event);
      const kind = type(event);
      const description = ((await event.request.formData()).get('description')?.toString() ?? '')
        .trim();
      // The admin form's wording, deliberately, so the two ways of editing the
      // same text cannot start disagreeing about what is wrong with it.
      if (!description) {
        return fail(400, { message: `Please describe the ${kind} offer.` });
      }

      await ensureCampaign(rest.id, kind, { description });
      return { saved: true as const };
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

    // Two actions rather than one taking a column name from the form: the two
    // mean different things, and a posted field naming which column to write is
    // a field somebody can post something else in.
    toggleText: async (event) => {
      const rest = await resolve(event);
      const kind = type(event);
      const next = await toggleTexts(rest.id, kind, 'channels');
      if (!next) return fail(404, { message: `This restaurant has no ${kind} offer set up yet.` });
      return { texts: next === 'both' };
    },

    toggleSequenceText: async (event) => {
      const rest = await resolve(event);
      const kind = type(event);
      // The reminder and review-request stages belong to the welcome campaign.
      // Nothing else has them, and a post saying otherwise is refused rather
      // than quietly writing a column that means nothing on that row.
      if (kind !== 'welcome') {
        return fail(400, { message: 'Only the welcome offer has reminder and review texts.' });
      }
      const next = await toggleTexts(rest.id, kind, 'sequenceChannels');
      if (!next) return fail(404, { message: 'This restaurant has no welcome offer set up yet.' });
      return { sequenceTexts: next === 'both' };
    }
  };
  return actions;
}
