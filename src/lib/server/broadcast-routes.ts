import { error, fail, redirect, type Actions, type RequestEvent } from '@sveltejs/kit';
import { parseBroadcastForm, parseScheduledFor } from './broadcast-form';
import { smsBodyBudget } from './sms/templates/broadcast';
import type { BroadcastSummary } from './broadcasts';
import {
  cancelBroadcast,
  countRecipients,
  createTemplate,
  deleteBroadcast,
  deleteTemplate,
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
import { effectiveAvgCheck } from './avg-check';
import { automationTotals } from './campaign-stats';
import { db } from './db';
import { campaign } from './db/schema';
import { AUTOMATION_TYPES, type AutomationType } from './offers';
import { EMAIL_RE, parsePromoCode } from './validation';
import { and, eq, inArray } from 'drizzle-orm';

/**
 * The load functions and actions behind both broadcast surfaces.
 *
 * `/admin/restaurants/[id]/campaigns` and `/dashboard/[slug]/campaigns` differ in
 * exactly one thing: where the restaurant id comes from. Everything else — what
 * the page shows, what each action validates, what it returns — is here, so the
 * two cannot drift into disagreeing about who may send what.
 *
 * Routes pass a `resolve` that produces the id: `params.id` for admin, the
 * session for owners. Nothing downstream ever reads it from the request body.
 *
 * The always-on campaigns have their own pages and their own factory in
 * `automation-routes.ts`, built the same way. What stays here is the list they
 * are shown on and everything to do with broadcasts.
 */

// Both resolvers return full restaurant rows; the fields named here are the
// ones the actions need. `timezone` because the composer's wall clocks belong
// to the restaurant, `name` because it is spent out of the SMS body's
// 160-character budget and the validator has to know its length.
type Resolve = (
  event: RequestEvent
) => Promise<{ id: string; name: string; timezone: string }>;

/**
 * The restaurant's always-on campaigns — which template each owns, and whether
 * it is switched on.
 *
 * One query for both, because every caller wants the same thing: the offer
 * library must hide *all* automation templates, and the campaigns page shows
 * them as their own cards. Splitting this per type would put the list one
 * round trip further behind for each automation added.
 */
async function automationCampaigns(restaurantId: string) {
  return db
    .select({
      campaignId: campaign.id,
      type: campaign.type,
      status: campaign.status,
      templateId: campaign.templateId,
      channels: campaign.channels
    })
    .from(campaign)
    .where(
      and(eq(campaign.restaurantId, restaurantId), inArray(campaign.type, [...AUTOMATION_TYPES]))
    );
}

/**
 * The offer library, minus the automations' own templates.
 *
 * Those are deliberately hidden: editing one through the library would silently
 * rewrite what an automation sends, and the RESTRICT foreign key means deleting
 * it fails anyway. The library is for offers a broadcast can attach, not for
 * the ones the signup flow and the birthday job depend on.
 */
async function libraryTemplates(restaurantId: string) {
  const [templates, automations] = await Promise.all([
    listTemplates(restaurantId),
    automationCampaigns(restaurantId)
  ]);
  const owned = new Set(automations.map((a) => a.templateId));
  return templates.filter((t) => !owned.has(t.id));
}

export async function listPageData(rest: {
  id: string;
  timezone: string;
  avgCheckCents: number;
}) {
  const restaurantId = rest.id;
  const [broadcasts, allTemplates, recipients, automations, avgCheck] = await Promise.all([
    listBroadcasts(restaurantId),
    listTemplates(restaurantId),
    // The whole opted-in list, which is what "your VIP list" means on a page
    // that is not about one particular broadcast. The editor counts differently
    // — see editorPageData.
    countRecipients(restaurantId),
    automationCampaigns(restaurantId),
    // What the rows' revenue is priced at. Not always the restaurant's column —
    // see `effectiveAvgCheck` — and it must be whatever the automation's own
    // page prices with, or the row and the page it opens disagree.
    effectiveAvgCheck(rest)
  ]);

  // The counts on the automation rows. Fetched after the batch above rather
  // than inside it because they are keyed by campaign id, which that batch is
  // what produces — and skipped entirely for a restaurant with no automation
  // rows, which is a real state (see the comment in always-on.svelte).
  //
  // `automationTotals`, not `automationStats`: the rows want three figures, and
  // the fuller call also fetches a 35-day daily series for a chart this page
  // does not draw. Over neon-http that is one wasted HTTP round trip per
  // automation on every load of the campaigns page.
  const counts = new Map(
    await Promise.all(
      automations.map(
        async (a) =>
          [
            a.type,
            await automationTotals({
              campaignId: a.campaignId,
              timezone: rest.timezone,
              avgCheckCents: avgCheck.cents
            })
          ] as const
      )
    )
  );

  // Split, not filtered-and-refetched: `listTemplates` above already returned
  // every template's text, so pairing it with the campaign row here costs
  // nothing, where a join per automation would cost a round trip each.
  //
  // Neither automation ever enters `listBroadcasts` — no subject or body, a
  // status the broadcast badge cannot render, and an id `getBroadcast`
  // deliberately 404s — which is why they arrive as their own fields.
  const owned = new Set(automations.map((a) => a.templateId));
  const automation = (type: AutomationType) => {
    const row = automations.find((a) => a.type === type);
    const template = allTemplates.find((t) => t.id === row?.templateId);
    return template
      ? {
          ...template,
          status: row!.status,
          // The column, not a "does it text?" boolean. It holds three values
          // and the row has to be able to say all three: collapsing 'sms' into
          // `texts: true` made the row read "Email and text" over a campaign
          // that sends no email at all.
          //
          // `reminderChannels` and `reviewChannels` are deliberately not
          // carried: the follow-up switches live on each automation's own
          // page, and a list row that reported states nobody could act on
          // from here would only raise questions it cannot answer.
          channels: row!.channels,
          // What the row says about how it is going. The full series is on the
          // automation's own page; the list wants the numbers an owner scans
          // for — how many came back, and what it earned.
          issued: counts.get(type)?.issued ?? 0,
          redeemed: counts.get(type)?.redeemed ?? 0,
          estimatedCents: counts.get(type)?.estimatedCents ?? 0
        }
      : undefined;
  };

  return {
    broadcasts,
    templates: allTemplates.filter((t) => !owned.has(t.id)),
    recipients,
    welcome: automation('welcome'),
    birthday: automation('birthday'),
    // Raw — everything that hands a zone to Intl goes through $lib/wall-clock,
    // which is where an unusable stored value falls back to UTC.
    timezone: rest.timezone
  };
}

/**
 * The URL segment used for a broadcast that does not exist yet. Composing
 * happens at `/campaigns/new` and the first save redirects to the real id, so
 * the editor is one component rather than a create form and an edit form.
 */
export const NEW = 'new';

/** An unsaved draft, shaped like a saved one so the editor needs no branch. */
function emptyBroadcast(): BroadcastSummary {
  return {
    id: '',
    name: '',
    channels: 'email',
    smsBody: '',
    subject: '',
    body: '',
    status: 'draft',
    templateId: null,
    offerEndsAt: null,
    scheduledFor: null,
    sentAt: null,
    createdAt: new Date(),
    run: null,
    progress: { sent: 0, failed: 0, pending: 0, worked: 0, remaining: null, smsSent: 0, smsFailed: 0 }
  };
}

/**
 * The composer.
 *
 * The recipient count here is measured **for this broadcast** rather than for
 * the restaurant, because the number is about to appear in a confirmation
 * dialog the sender presses a button under. An offer drop skips guests already
 * holding a live offer, so counting the whole list would show a figure larger
 * than what `startBroadcast` goes on to send — the owner confirms 500 and then
 * watches the progress stop at 420, which reads as lost mail.
 *
 * For the same reason the count exempts this broadcast's own run once one
 * exists: the drain sends by that rule, and without the exemption the number
 * shrinks as the run mints its own offers — the owner watches their list
 * apparently empty itself while the send is going well.
 *
 * Deliberately does not call `listPageData`: it needs the templates, not the
 * history, and pulling the full broadcast list on every editor open would run
 * the three-query batch and throw the result away.
 */
export async function editorPageData(
  rest: { id: string; name: string; timezone: string },
  campaignId: string,
  origin: string
) {
  const restaurantId = rest.id;
  const timezone = rest.timezone;
  // The budget varies by *template*, because attaching an offer costs the text
  // its link — and its template's promo code, whose length differs between
  // templates — out of the same 160. One figure per template plus the
  // announcement shape, so the counter under the field can follow the picker
  // without a round trip. Computed on the server so the browser never needs
  // the deployment's origin.
  const budgetsFor = (templates: Array<{ id: string; promoCode: string | null }>) => ({
    withoutOffer: smsBodyBudget({ restaurantName: rest.name, origin, hasOffer: false }),
    byTemplate: Object.fromEntries(
      templates.map((t) => [
        t.id,
        smsBodyBudget({ restaurantName: rest.name, origin, hasOffer: true, promoCode: t.promoCode })
      ])
    ) as Record<string, number>
  });

  if (campaignId === NEW) {
    const [templates, recipients] = await Promise.all([
      libraryTemplates(restaurantId),
      // A blank draft has no template yet, so it is an announcement until one
      // is picked; the count re-measures on save.
      countRecipients(restaurantId)
    ]);
    return {
      broadcast: emptyBroadcast(),
      templates,
      recipients,
      previewHtml: '',
      timezone,
      restaurantName: rest.name,
      smsBudget: budgetsFor(templates)
    };
  }

  const found = await getBroadcast(restaurantId, campaignId);
  // Scoped by restaurant inside getBroadcast, so somebody else's campaign id is
  // indistinguishable from one that never existed. That is the intent.
  if (!found) error(404, 'That campaign no longer exists.');

  const [templates, recipients, previewHtml] = await Promise.all([
    libraryTemplates(restaurantId),
    countRecipients(restaurantId, {
      isOfferDrop: Boolean(found.templateId),
      exemptRunId: found.run?.id,
      // The saved channels, not the ones being picked: this is the audience the
      // send would reach if it started now, and it re-measures on save.
      channels: found.channels
    }),
    previewBroadcast(restaurantId, found, origin)
  ]);
  return {
    broadcast: found,
    templates,
    recipients,
    previewHtml,
    timezone,
    restaurantName: rest.name,
    smsBudget: budgetsFor(templates)
  };
}

const SAVE_MESSAGES: Record<SaveFailure, string> = {
  'not-editable': 'That campaign can no longer be edited.',
  'offer-ends-before-send':
    'The offer would end before this campaign is scheduled to send. Pick a later end date, or bring the send time forward.'
};

const START_MESSAGES: Record<StartFailure, string> = {
  // Interpolated rather than spelled out: the number and the copy drifted apart
  // once already.
  'rate-limited': `That's ${SENDS_PER_DAY} one-time campaigns today already. You can send more tomorrow.`,
  'too-many-recipients': 'This list is larger than a single one-time campaign can send to.',
  'no-recipients': 'There is nobody to send to yet — your VIP list is empty.',
  'not-startable': 'This campaign has already been sent or cancelled.',
  paused: 'This restaurant is paused, so no automated mail is going out.',
  'past-schedule': 'Please choose a send time in the future.',
  'offer-ended': "The offer's end date will have passed by then. Pick a new end date, then send.",
  demo: 'The demo restaurant never sends one-time campaigns — its signups are real people from the marketing site.'
};

export interface BroadcastRouteContext {
  /** Whose restaurant this is — `params.id` for admin, the session for owners. */
  resolve: Resolve;
  /** Where a redirect after create or delete should land. */
  basePath: (event: RequestEvent) => string;
  /**
   * The campaign being acted on, empty on the list page. Passed in rather than
   * read from `event.params` here, so this module stays ignorant of what the
   * two route trees call their segments.
   */
  campaignId: (event: RequestEvent) => string;
}

/** Every action both surfaces expose. */
export function broadcastActions({ resolve, basePath, campaignId }: BroadcastRouteContext) {
  const actions: Actions = {
    save: async (event) => {
      const rest = await resolve(event);
      const form = parseBroadcastForm(await event.request.formData(), {
        timeZone: rest.timezone,
        restaurantName: rest.name,
        // The validator measures the SMS budget against the selected
        // template's own promo code, so it needs the list.
        templates: await listTemplates(rest.id),
        origin: event.url.origin
      });
      if (form.message) return fail(400, { values: form.values, message: form.message });

      const existing = campaignId(event);
      const saved = await saveBroadcast(rest.id, form.parsed, existing || undefined);
      if (!saved.ok) {
        return fail(400, { values: form.values, message: SAVE_MESSAGES[saved.reason] });
      }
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
      // From the route, never the body. `deleteBroadcast` scopes by restaurant
      // so a posted id could not reach anything anyway, but accepting one here
      // would contradict the rule this whole module is built on and invite the
      // next action to do the same somewhere it does matter.
      const deleted = await deleteBroadcast(rest.id, campaignId(event));
      if (!deleted) return fail(400, { message: 'Only a draft can be deleted.' });
      redirect(303, basePath(event));
    },

    test: async (event) => {
      const rest = await resolve(event);
      const to = (
        (await event.request.formData()).get('to')?.toString() ?? ''
      )
        .trim()
        .toLowerCase();
      if (!EMAIL_RE.test(to)) {
        return fail(400, { message: 'Please enter a valid address to send the test to.' });
      }

      const sent = await sendTestBroadcast(
        rest.id,
        campaignId(event),
        to,
        event.url.origin
      );
      if (!sent) return fail(500, { message: "We couldn't send the test just now." });
      return { tested: true as const, to };
    },

    addTemplate: async (event) => {
      const rest = await resolve(event);
      const formData = await event.request.formData();
      const name = (formData.get('templateName')?.toString() ?? '').trim();
      const description = (formData.get('templateDescription')?.toString() ?? '').trim();
      const promo = parsePromoCode(formData.get('templatePromoCode')?.toString() ?? '');

      if (!name) return fail(400, { message: 'Please name the offer.' });
      if (!description) return fail(400, { message: 'Please describe the offer.' });
      if (promo.message) return fail(400, { message: promo.message });

      const templateId = await createTemplate(rest.id, { name, description, promoCode: promo.code });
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
