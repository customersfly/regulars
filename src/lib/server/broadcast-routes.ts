import { modeOf } from '$lib/redemption';
import { countsFor, listPartners, sourceCounts } from './partners';
import { error, fail, redirect, type Actions, type RequestEvent } from '@sveltejs/kit';
import { parseBroadcastForm, parseScheduledFor } from './broadcast-form';
import { smsBodyBudget } from './sms/templates/broadcast';
import {
  cancelBroadcast,
  countRecipients,
  createTemplate,
  deleteBroadcast,
  deleteTemplate,
  emptyBroadcast,
  getBroadcast,
  listBroadcasts,
  listTemplates,
  previewBroadcast,
  saveBroadcast,
  sendTestBroadcast,
  SENDS_PER_DAY,
  startBroadcast,
  type SaveFailure,
  type StartFailure
} from './broadcasts';
import { automationTotals } from './campaign-stats';
import { db } from './db';
import { campaign } from './db/schema';
import { AUTOMATION_TYPES, type AutomationType } from './automations';
import { EMAIL_RE, parseOfferLink, parsePromoCode } from './validation';
import { and, eq, inArray } from 'drizzle-orm';

/**
 * The load functions and actions behind the campaigns list and the broadcast
 * composer (`/dashboard/[slug]/campaigns`; the automations have their own
 * factory in `automation-routes.ts`). The `resolve` seam is not indirection to
 * inline: a POST runs no parent load, so it is the whole authorization in
 * front of every action here. Nothing reads the restaurant from the body.
 */

// `name` is spent out of the SMS body's 160-character budget, so the validator needs it.
type Resolve = (event: RequestEvent) => Promise<{ id: string; name: string; timezone: string }>;

/** The restaurant's always-on campaigns, one query for all types. */
async function automationCampaigns(restaurantId: string) {
  return db
    .select({
      campaignId: campaign.id,
      type: campaign.type,
      status: campaign.status,
      channels: campaign.channels
    })
    .from(campaign)
    .where(
      and(eq(campaign.restaurantId, restaurantId), inArray(campaign.type, [...AUTOMATION_TYPES]))
    );
}

/** The offer library is the templates no automation owns. Each automation's page edits its own set. */
const inLibrary = (t: { campaignId: string | null }) => t.campaignId === null;

async function libraryTemplates(restaurantId: string) {
  return (await listTemplates(restaurantId)).filter(inLibrary);
}

export async function listPageData(rest: {
  id: string;
  timezone: string;
  /** A paused restaurant sends nothing, whatever a campaign's status says. */
  pausedAt: Date | null;
  /** Which doors the links have, so the cards caption their rate honestly. */
  redemption: string;
}) {
  const restaurantId = rest.id;
  const mode = modeOf(rest.redemption);
  const [broadcasts, allTemplates, recipients, automations] = await Promise.all([
    listBroadcasts(restaurantId),
    listTemplates(restaurantId),
    // The whole opted-in list; the editor counts per broadcast instead.
    countRecipients(restaurantId),
    automationCampaigns(restaurantId)
  ]);

  // `automationTotals`, not `automationStats`: the fuller call fetches a daily
  // series for a chart this page does not draw, one round trip per automation.
  const counted = await Promise.all(
    automations.map(async (a) => ({
      ...a,
      totals: await automationTotals({
        campaignId: a.campaignId,
        timezone: rest.timezone,
        redemption: mode
      })
    }))
  );

  // Live partner codes only; retired ones are the admin's to see.
  const partners = (await listPartners(restaurantId)).filter((p) => p.retiredAt === null);
  const partnerCounts = partners.length
    ? await sourceCounts(
        restaurantId,
        automations.find((a) => a.type === 'welcome')?.campaignId,
        mode
      )
    : new Map();

  // The automations never enter `listBroadcasts`, so they arrive as their own fields.
  const automation = (type: AutomationType) => {
    const row = counted.find((a) => a.type === type);
    if (!row) return undefined;
    // The row names the set's first offer; `offerCount` says there are more.
    const owned = allTemplates
      .filter((t) => t.campaignId === row.campaignId && t.retiredAt === null)
      // `automationTemplates`' order, tiebreak included, so the list and
      // the issuer agree on which offer is first.
      .sort((a, b) => a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime());
    if (owned.length === 0) return undefined;
    return {
      ...owned[0],
      offerCount: owned.length,
      status: row.status,
      // The column, not a boolean: 'sms' alone must not read as "Email and text".
      channels: row.channels,
      ...row.totals
    };
  };

  return {
    broadcasts,
    templates: allTemplates.filter(inLibrary),
    recipients,
    welcome: automation('welcome'),
    birthday: automation('birthday'),
    referral: automation('referral'),
    // Raw: $lib/wall-clock is where an unusable zone falls back to UTC.
    timezone: rest.timezone,
    // A paused restaurant sends nothing, so an "Active" badge alone would mislead.
    paused: rest.pausedAt !== null,
    redemption: mode,
    partners: partners.map((p) => ({
      key: p.key,
      name: p.name,
      pdfReady: p.qrPdfKey !== null,
      ...countsFor(partnerCounts, p.id)
    }))
  };
}

/** The URL segment for a broadcast that does not exist yet; the first save redirects to the real id. */
export const NEW = 'new';

/**
 * The composer. The recipient count is measured for this broadcast's saved
 * channels, the same rule `startBroadcast` sends by, since it appears in the
 * confirmation dialog. A blank draft starts on email; the count re-measures on save.
 */
export async function editorPageData(
  rest: { id: string; name: string; timezone: string; redemption: string },
  campaignId: string,
  origin: string
) {
  const isNew = campaignId === NEW;
  const broadcast = isNew ? emptyBroadcast() : await getBroadcast(rest.id, campaignId);
  // Scoped by restaurant, so another restaurant's id is a 404. That is the intent.
  if (!broadcast) error(404, 'That campaign no longer exists.');

  const [templates, recipients, previewHtml] = await Promise.all([
    libraryTemplates(rest.id),
    countRecipients(rest.id, { channels: broadcast.channels }),
    isNew ? '' : previewBroadcast(rest.id, broadcast, origin)
  ]);

  // The budget varies by template (the link and the promo code come out of the
  // same 160), so one figure per template lets the counter follow the picker
  // without a round trip. Server-side so the browser never needs the origin.
  const budget = (offer: { promoCode: string | null } | null) =>
    smsBodyBudget({
      restaurantName: rest.name,
      origin,
      hasOffer: offer !== null,
      promoCode: offer?.promoCode
    });

  return {
    broadcast,
    templates,
    recipients,
    previewHtml,
    timezone: rest.timezone,
    restaurantName: rest.name,
    redemption: modeOf(rest.redemption),
    smsBudget: {
      withoutOffer: budget(null),
      // Fallback for a template id with no figure, priced at the longest promo
      // code the form accepts so it can only under-promise.
      withOfferFloor: budget({ promoCode: 'X'.repeat(16) }),
      byTemplate: Object.fromEntries(templates.map((t) => [t.id, budget(t)]))
    }
  };
}

const SAVE_MESSAGES: Record<SaveFailure, string> = {
  'not-editable': 'That campaign can no longer be edited.'
};

const START_MESSAGES: Record<StartFailure, string> = {
  'rate-limited': `That's ${SENDS_PER_DAY} one-time campaigns today already. You can send more tomorrow.`,
  'too-many-recipients': 'This list is larger than a single one-time campaign can send to.',
  'no-recipients': 'There is nobody to send to yet: your VIP list is empty.',
  'not-startable': 'This campaign has already been sent or cancelled.',
  paused: 'This restaurant is paused, so no automated mail is going out.',
  'past-schedule': 'Please choose a send time in the future.',
  demo: 'The demo restaurant never sends one-time campaigns. Its signups are real people from the marketing site.'
};

export interface BroadcastRouteContext {
  /** Whose restaurant this is; the whole authorization in front of every action. */
  resolve: Resolve;
  /** Where a redirect after create or delete should land. */
  basePath: (event: RequestEvent) => string;
  /** The campaign being acted on, empty on the list page. */
  campaignId: (event: RequestEvent) => string;
}

/** Every action the campaigns surface exposes. */
export function broadcastActions({ resolve, basePath, campaignId }: BroadcastRouteContext) {
  const actions: Actions = {
    save: async (event) => {
      const rest = await resolve(event);
      const form = parseBroadcastForm(await event.request.formData(), {
        restaurantName: rest.name,
        // The SMS budget is measured against the selected template's promo code.
        templates: await listTemplates(rest.id),
        origin: event.url.origin
      });
      if (form.message) return fail(400, { message: form.message });

      const existing = campaignId(event);
      const saved = await saveBroadcast(rest.id, form.parsed, existing || undefined);
      if (!saved.ok) return fail(400, { message: SAVE_MESSAGES[saved.reason] });
      // A new one gets its own URL so the editor has something to save against.
      if (!existing) redirect(303, `${basePath(event)}/${saved.id}`);
      return { saved: true as const };
    },

    start: async (event) => {
      const rest = await resolve(event);
      const formData = await event.request.formData();
      const when = (formData.get('scheduledFor')?.toString() ?? '').trim();
      const { scheduledFor, message } = parseScheduledFor(when, rest.timezone);
      if (message) return fail(400, { message });

      const result = await startBroadcast({
        restaurantId: rest.id,
        campaignId: campaignId(event),
        scheduledFor
      });
      if (!result.ok) return fail(400, { message: START_MESSAGES[result.reason] });
      return { started: true as const, scheduled: result.scheduled };
    },

    cancel: async (event) => {
      const rest = await resolve(event);
      const stopped = await cancelBroadcast(rest.id, campaignId(event));
      if (!stopped) return fail(400, { message: 'That campaign could not be stopped.' });
      return { cancelled: true as const };
    },

    remove: async (event) => {
      const rest = await resolve(event);
      // The id comes from the route, never the body.
      const deleted = await deleteBroadcast(rest.id, campaignId(event));
      if (!deleted) return fail(400, { message: 'Only a draft can be deleted.' });
      redirect(303, basePath(event));
    },

    test: async (event) => {
      const rest = await resolve(event);
      const to = ((await event.request.formData()).get('to')?.toString() ?? '')
        .trim()
        .toLowerCase();
      if (!EMAIL_RE.test(to)) {
        return fail(400, { message: 'Please enter a valid address to send the test to.' });
      }

      const sent = await sendTestBroadcast(rest.id, campaignId(event), to, event.url.origin);
      if (!sent) return fail(500, { message: "We couldn't send the test just now." });
      return { tested: true as const, to };
    },

    addTemplate: async (event) => {
      const rest = await resolve(event);
      const formData = await event.request.formData();
      const name = (formData.get('templateName')?.toString() ?? '').trim();
      const description = (formData.get('templateDescription')?.toString() ?? '').trim();
      const promo = parsePromoCode(formData.get('templatePromoCode')?.toString() ?? '');
      const link = parseOfferLink(formData.get('templateOrderingUrl')?.toString() ?? '');

      if (!name) return fail(400, { message: 'Please name the offer.' });
      if (!description) return fail(400, { message: 'Please describe the offer.' });
      if (promo.message) return fail(400, { message: promo.message });
      if (link.message) return fail(400, { message: link.message });

      const templateId = await createTemplate(rest.id, {
        name,
        description,
        promoCode: promo.code,
        orderingUrl: link.url
      });
      return { templateAdded: true as const, templateId };
    },

    removeTemplate: async (event) => {
      const rest = await resolve(event);
      const id = (await event.request.formData()).get('templateId')?.toString() ?? '';
      const deleted = await deleteTemplate(rest.id, id);
      if (!deleted) {
        return fail(400, {
          message: 'That offer is attached to a one-time campaign, so it cannot be deleted.'
        });
      }
      return { templateRemoved: true as const };
    }
  };
  return actions;
}
