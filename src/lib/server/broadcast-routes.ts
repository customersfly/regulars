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
import { db } from './db';
import { campaign, restaurant } from './db/schema';
import {
  AUTOMATION_TYPES,
  ensureBirthdayCampaign,
  ensureWelcomeCampaign,
  type AutomationType
} from './offers';
import { sendsSms } from './sending';
import { EMAIL_RE } from './validation';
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
 */

// Both resolvers return full restaurant rows; the fields named here are the
// ones the actions need. `timezone` because the composer's wall clocks belong
// to the restaurant, `name` and `codePrefix` because both are spent out of the
// SMS body's 160-character budget and the validator has to know their length.
type Resolve = (
  event: RequestEvent
) => Promise<{ id: string; name: string; timezone: string; codePrefix: string }>;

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
      type: campaign.type,
      status: campaign.status,
      templateId: campaign.templateId,
      channels: campaign.channels,
      sequenceChannels: campaign.sequenceChannels
    })
    .from(campaign)
    .where(
      and(eq(campaign.restaurantId, restaurantId), inArray(campaign.type, [...AUTOMATION_TYPES]))
    );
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

export async function listPageData(rest: { id: string; timezone: string }) {
  const restaurantId = rest.id;
  const [broadcasts, allTemplates, recipients, automations] = await Promise.all([
    listBroadcasts(restaurantId),
    listTemplates(restaurantId),
    // The whole opted-in list, which is what "your VIP list" means on a page
    // that is not about one particular broadcast. The editor counts differently
    // — see editorPageData.
    countRecipients(restaurantId),
    automationCampaigns(restaurantId)
  ]);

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
          texts: sendsSms(row!.channels),
          // Only the welcome campaign's is meaningful — the reminder and
          // review-request stages hang off it — so the birthday card simply
          // never renders this one.
          sequenceTexts: sendsSms(row!.sequenceChannels)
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
  rest: { id: string; name: string; timezone: string; codePrefix: string },
  campaignId: string,
  origin: string
) {
  const restaurantId = rest.id;
  const timezone = rest.timezone;
  // Both shapes, because attaching an offer costs the text its code and link —
  // roughly 45 septets — and the counter under the field has to follow the
  // picker without a round trip. Computed on the server so the browser never
  // needs the restaurant's code prefix or the deployment's origin.
  const smsBudget = {
    withOffer: smsBodyBudget({
      restaurantName: rest.name,
      codePrefix: rest.codePrefix,
      origin,
      hasOffer: true
    }),
    withoutOffer: smsBodyBudget({
      restaurantName: rest.name,
      codePrefix: rest.codePrefix,
      origin,
      hasOffer: false
    })
  };
  const shared = { timezone, smsBudget, restaurantName: rest.name };

  if (campaignId === NEW) {
    const [templates, recipients] = await Promise.all([
      libraryTemplates(restaurantId),
      // A blank draft has no template yet, so it is an announcement until one
      // is picked; the count re-measures on save.
      countRecipients(restaurantId)
    ]);
    return { broadcast: emptyBroadcast(), templates, recipients, previewHtml: '', ...shared };
  }

  const found = await getBroadcast(restaurantId, campaignId);
  // Scoped by restaurant inside getBroadcast, so somebody else's campaign id is
  // indistinguishable from one that never existed. That is the intent.
  if (!found) error(404, 'That broadcast no longer exists.');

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
  return { broadcast: found, templates, recipients, previewHtml, ...shared };
}

const SAVE_MESSAGES: Record<SaveFailure, string> = {
  'not-editable': 'That broadcast can no longer be edited.',
  'offer-ends-before-send':
    'The offer would end before this broadcast is scheduled to send. Pick a later end date, or bring the send time forward.'
};

const START_MESSAGES: Record<StartFailure, string> = {
  // Interpolated rather than spelled out: the number and the copy drifted apart
  // once already.
  'rate-limited': `That's ${SENDS_PER_DAY} broadcasts today already. You can send more tomorrow.`,
  'too-many-recipients': 'This list is larger than a single broadcast can send to.',
  'no-recipients': 'There is nobody to send to yet — your VIP list is empty.',
  'not-startable': 'This broadcast has already been sent or cancelled.',
  paused: 'This restaurant is paused, so no automated mail is going out.',
  'past-schedule': 'Please choose a send time in the future.',
  'offer-ended': "The offer's end date will have passed by then. Pick a new end date, then send.",
  demo: 'The demo restaurant never sends broadcasts — its signups are real people from the marketing site.'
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
        codePrefix: rest.codePrefix,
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
      if (!stopped) return fail(400, { message: 'That broadcast could not be stopped.' });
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
      const daysRaw = (formData.get('templateExpiryDays')?.toString() ?? '').trim();
      const expiryDays = daysRaw ? Number(daysRaw) : null;

      if (!name) return fail(400, { message: 'Please name the offer.' });
      if (!description) return fail(400, { message: 'Please describe the offer.' });
      if (expiryDays !== null && (!Number.isInteger(expiryDays) || expiryDays < 1 || expiryDays > 365)) {
        return fail(400, { message: 'Offer expiry must be between 1 and 365 days.' });
      }

      await createTemplate(rest.id, { name, description, expiryDays });
      return { templateAdded: true as const };
    },

    /**
     * The welcome offer's text, edited in place on the campaigns page.
     *
     * Goes through `ensureWelcomeCampaign` rather than updating the template
     * directly: it is the one writer of these two rows, it is idempotent, and
     * it survives a concurrent create without a transaction (neon-http has
     * none). The admin's restaurant form calls exactly the same helper.
     *
     * Only `description` is passed. `ensureWelcomeCampaign` treats an absent
     * `expiryDays` as "leave it alone" — spelling it out here as `null` would
     * silently reset how long every future welcome offer lasts.
     */
    saveWelcome: async (event) => {
      const rest = await resolve(event);
      const description = ((await event.request.formData()).get('description')?.toString() ?? '')
        .trim();
      // The admin form's wording, deliberately, so the two ways of editing the
      // same text cannot start disagreeing about what is wrong with it.
      if (!description) return fail(400, { message: 'Please describe the welcome offer.' });

      await ensureWelcomeCampaign(rest.id, { description });
      return { welcomeSaved: true as const };
    },

    /**
     * The birthday offer's text. Never touches `status` — `ensureCampaign`
     * leaves it alone on an existing row — so editing the wording of a draft
     * cannot switch the automation on by accident.
     */
    saveBirthday: async (event) => {
      const rest = await resolve(event);
      const description = ((await event.request.formData()).get('description')?.toString() ?? '')
        .trim();
      if (!description) return fail(400, { message: 'Please describe the birthday offer.' });

      await ensureBirthdayCampaign(rest.id, { description });
      return { birthdaySaved: true as const };
    },

    /**
     * Turns the birthday automation on or off, following `togglePause`'s shape:
     * the new state is derived from the stored row, never posted, so a stale
     * page cannot flip it the wrong way.
     */
    toggleBirthday: async (event) => {
      const rest = await resolve(event);
      const [row] = await db
        .select({ id: campaign.id, status: campaign.status })
        .from(campaign)
        .where(and(eq(campaign.restaurantId, rest.id), eq(campaign.type, 'birthday')))
        .limit(1);
      // Nothing to toggle. Provisioning creates this, and the admin form heals
      // it, so the honest answer is to say so rather than silently create one
      // here and switch it on in the same breath.
      if (!row) {
        return fail(404, { message: "This restaurant has no birthday offer set up yet." });
      }

      const status = row.status === 'active' ? 'draft' : 'active';
      await db.update(campaign).set({ status }).where(eq(campaign.id, row.id));
      return { birthdayActive: status === 'active' };
    },

    // One action per switch rather than one taking a name from the form: the
    // three mean different things, and a posted field naming which column to
    // write is a field somebody can post something else in.
    toggleWelcomeText: async (event) => {
      const rest = await resolve(event);
      const next = await toggleTexts(rest.id, 'welcome', 'channels');
      if (!next) return fail(404, { message: 'This restaurant has no welcome offer set up yet.' });
      return { welcomeTexts: next === 'both' };
    },

    toggleSequenceText: async (event) => {
      const rest = await resolve(event);
      const next = await toggleTexts(rest.id, 'welcome', 'sequenceChannels');
      if (!next) return fail(404, { message: 'This restaurant has no welcome offer set up yet.' });
      return { sequenceTexts: next === 'both' };
    },

    toggleBirthdayText: async (event) => {
      const rest = await resolve(event);
      const next = await toggleTexts(rest.id, 'birthday', 'channels');
      if (!next) return fail(404, { message: 'This restaurant has no birthday offer set up yet.' });
      return { birthdayTexts: next === 'both' };
    },

    removeTemplate: async (event) => {
      const rest = await resolve(event);
      const id = (await event.request.formData()).get('templateId')?.toString() ?? '';
      const deleted = await deleteTemplate(rest.id, id);
      if (!deleted) {
        return fail(400, {
          message: 'That offer is attached to a broadcast, so it cannot be deleted.'
        });
      }
      return { templateRemoved: true as const };
    }
  };
  return actions;
}
