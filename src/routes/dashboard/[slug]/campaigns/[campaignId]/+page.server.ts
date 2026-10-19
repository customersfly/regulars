import { error, fail, redirect } from '@sveltejs/kit';
import { gsm7, septets, sendsEmail, sendsSms } from '#lib/sms.js';
import { restaurantOf } from '#lib/server/access.js';
import {
  BROADCAST_CHANNELS,
  cancelBroadcast,
  countRecipients,
  deleteBroadcast,
  emptyBroadcast,
  getBroadcast,
  listTemplates,
  previewBroadcast,
  saveBroadcast,
  sendTestBroadcast,
  SENDS_PER_DAY,
  startBroadcast,
  type BroadcastInput,
  type StartFailure
} from '#lib/server/broadcasts.js';
import { smsBodyBudget } from '#lib/server/sms/templates.js';
import { parseDateTimeLocalInZone } from '#lib/server/time.js';
import { EMAIL_RE, formText } from '#lib/server/validation.js';
import type { Actions, PageServerLoad } from './$types';

/** The segment of a broadcast that does not exist yet; its first save redirects to the real id. */
const NEW = 'new';

const MAX_BODY = 4_000;
const MAX_SUBJECT = 150;

/**
 * The septets a text has left. Its offer link and promo code come out of the
 * same 160, and the link's host is longer on a preview than in production.
 */
const budget = (restaurantName: string, origin: string, offer?: { promoCode: string | null }) =>
  smsBodyBudget({
    restaurantName,
    origin,
    hasOffer: offer !== undefined,
    promoCode: offer?.promoCode
  });

export const load = (async ({ locals, params, url }) => {
  const rest = restaurantOf({ locals, params });
  const isNew = params.campaignId === NEW;
  const broadcast = isNew ? emptyBroadcast() : await getBroadcast(rest.id, params.campaignId);
  if (!broadcast) error(404, 'That campaign no longer exists.');

  const [all, recipients, previewHtml] = await Promise.all([
    listTemplates(rest.id),
    // By this broadcast's saved channels, the rule `startBroadcast` sends by.
    countRecipients(rest.id, { channels: broadcast.channels }),
    isNew ? '' : previewBroadcast(rest.id, broadcast, url.origin)
  ]);
  const templates = all.filter((t) => t.campaignId === null);

  return {
    broadcast,
    templates,
    recipients,
    previewHtml,
    timezone: rest.timezone,
    redemption: rest.redemption,
    // Per template, so the counter follows the picker without a round trip. A
    // template missing from the map (just added) is priced at the longest code.
    smsBudget: {
      withoutOffer: budget(rest.name, url.origin),
      withOfferFloor: budget(rest.name, url.origin, { promoCode: 'X'.repeat(16) }),
      byTemplate: Object.fromEntries(templates.map((t) => [t.id, budget(rest.name, url.origin, t)]))
    }
  };
}) satisfies PageServerLoad;

const START_MESSAGES: Record<StartFailure, string> = {
  'rate-limited': `That's ${SENDS_PER_DAY} one-time campaigns today already. You can send more tomorrow.`,
  'too-many-recipients': 'This list is larger than a single one-time campaign can send to.',
  'no-recipients': 'There is nobody to send to yet: your VIP list is empty.',
  'not-startable': 'This campaign has already been sent or cancelled.',
  paused: 'This restaurant is paused, so no automated mail is going out.',
  'past-schedule': 'Please choose a send time in the future.',
  demo: 'The demo restaurant never sends one-time campaigns. Its signups are real people from the marketing site.'
};

/** Why the composer's form cannot be saved, or null. */
function problemWith(input: BroadcastInput, smsBudget: number): string | null {
  const email = sendsEmail(input.channels);
  const text = sendsSms(input.channels);
  const smsUsed = septets(gsm7(input.smsBody));
  // Email fields are checked only when email is on: a text-only save still
  // carries them as hidden inputs, and a field off screen must not refuse it.
  if (!input.name) return 'Please name this campaign, so you can find it later.';
  if (email && !input.subject) return 'Please write a subject line.';
  if (email && input.subject.length > MAX_SUBJECT) {
    return `Subject lines must be ${MAX_SUBJECT} characters or fewer.`;
  }
  if (email && !input.body) return 'Please write the email.';
  if (email && input.body.length > MAX_BODY) {
    return `The email must be ${MAX_BODY} characters or fewer.`;
  }
  if (text && !input.smsBody) return 'Please write the text message.';
  if (text && smsUsed > smsBudget) {
    return `The text message is ${smsUsed - smsBudget} characters too long. It has to fit one message, including your name, the offer link and code, and the STOP notice.`;
  }
  return null;
}

export const actions = {
  save: async ({ locals, params, request, url }) => {
    const rest = restaurantOf({ locals, params });
    const formData = await request.formData();
    const input: BroadcastInput = {
      name: formText(formData, 'name'),
      // Anything unrecognised reads as email: a typo must not start texting a list.
      channels: BROADCAST_CHANNELS.find((c) => c === formText(formData, 'channels')) ?? 'email',
      smsBody: formText(formData, 'smsBody'),
      subject: formText(formData, 'subject'),
      body: formText(formData, 'body'),
      templateId: formText(formData, 'templateId') || null
    };
    const template = (await listTemplates(rest.id)).find((t) => t.id === input.templateId);
    const problem = problemWith(
      input,
      budget(
        rest.name,
        url.origin,
        input.templateId ? { promoCode: template?.promoCode ?? null } : undefined
      )
    );
    if (problem) return fail(400, { message: problem });

    const isNew = params.campaignId === NEW;
    const saved = await saveBroadcast(rest.id, input, isNew ? undefined : params.campaignId);
    if (!saved.ok) return fail(400, { message: 'That campaign can no longer be edited.' });
    if (isNew) redirect(303, `/dashboard/${rest.slug}/campaigns/${saved.id}`);
    return { saved: true as const };
  },

  start: async ({ locals, params, request }) => {
    const rest = restaurantOf({ locals, params });
    // A wall clock in the restaurant's zone; blank means "send now".
    const when = formText(await request.formData(), 'scheduledFor');
    const scheduledFor = parseDateTimeLocalInZone(when, rest.timezone);
    if (when && !scheduledFor) return fail(400, { message: 'Please enter a valid send time.' });

    const result = await startBroadcast(rest.id, params.campaignId, scheduledFor);
    if (!result.ok) return fail(400, { message: START_MESSAGES[result.reason] });
    return { started: true as const, scheduled: result.scheduled };
  },

  cancel: async ({ locals, params }) => {
    const rest = restaurantOf({ locals, params });
    if (!(await cancelBroadcast(rest.id, params.campaignId))) {
      return fail(400, { message: 'That campaign could not be stopped.' });
    }
    return { cancelled: true as const };
  },

  remove: async ({ locals, params }) => {
    const rest = restaurantOf({ locals, params });
    if (!(await deleteBroadcast(rest.id, params.campaignId))) {
      return fail(400, { message: 'Only a draft can be deleted.' });
    }
    redirect(303, `/dashboard/${rest.slug}/campaigns`);
  },

  test: async ({ locals, params, request, url }) => {
    const rest = restaurantOf({ locals, params });
    const to = formText(await request.formData(), 'to').toLowerCase();
    if (!EMAIL_RE.test(to)) {
      return fail(400, { message: 'Please enter a valid address to send the test to.' });
    }
    if (!(await sendTestBroadcast(rest.id, params.campaignId, to, url.origin))) {
      return fail(500, { message: "We couldn't send the test just now." });
    }
    return { tested: true as const, to };
  }
} satisfies Actions;
