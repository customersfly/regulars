import * as v from 'valibot';
import { invalid, redirect } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import { gsm7, septets, sendsEmail, sendsSms } from '#lib/sms.js';
import { ownerRestaurant } from '#lib/server/access.js';
import {
  BROADCAST_CHANNELS,
  cancelBroadcast,
  deleteBroadcast,
  listTemplates,
  saveBroadcast,
  sendTestBroadcast,
  SENDS_PER_DAY,
  startBroadcast,
  type BroadcastInput,
  type StartFailure
} from '#lib/server/broadcasts.js';
import { smsBodyBudget } from '#lib/server/sms/templates.js';
import { parseDateTimeLocalInZone } from '#lib/server/time.js';
import { EMAIL_RE } from '#lib/server/validation.js';

/**
 * The one-time campaign composer's writes. Every form carries the
 * restaurant's slug and the campaign's id as hidden fields; the slug is
 * re-authorized through `ownerRestaurant` (the hook leaves remote calls to
 * the function) and every writer scopes the campaign id to that restaurant.
 */

/** The segment of a broadcast that does not exist yet; its first save redirects to the real id. */
const NEW = 'new';

const MAX_BODY = 4_000;
const MAX_SUBJECT = 150;

const broadcast = { slug: v.string(), campaignId: v.string() };

const text = v.pipe(v.string(), v.trim());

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

export const save = form(
  v.object({
    ...broadcast,
    name: text,
    // Anything unrecognised reads as email: a typo must not start texting a list.
    channels: v.pipe(
      v.string(),
      v.transform((posted) => BROADCAST_CHANNELS.find((c) => c === posted) ?? 'email')
    ),
    smsBody: text,
    subject: text,
    body: text,
    templateId: v.pipe(
      text,
      v.transform((id) => id || null)
    )
  }),
  async ({ slug, campaignId, ...input }) => {
    const rest = await ownerRestaurant(slug);
    // The text's offer link and promo code come out of the same 160, and the
    // link's host is longer on a preview than in production.
    const template = (await listTemplates(rest.id)).find((t) => t.id === input.templateId);
    const smsBudget = smsBodyBudget({
      restaurantName: rest.name,
      origin: getRequestEvent().url.origin,
      hasOffer: input.templateId !== null,
      promoCode: template?.promoCode ?? null
    });
    const problem = problemWith(input, smsBudget);
    if (problem) invalid(problem);

    const isNew = campaignId === NEW;
    const saved = await saveBroadcast(rest.id, input, isNew ? undefined : campaignId);
    if (!saved.ok) invalid('That campaign can no longer be edited.');
    if (isNew) redirect(303, `/dashboard/${rest.slug}/campaigns/${saved.id}`);
    return { saved: true as const };
  }
);

/** A wall clock in the restaurant's zone; blank means "send now". */
export const start = form(
  v.object({ ...broadcast, scheduledFor: text }),
  async ({ slug, campaignId, scheduledFor: when }) => {
    const rest = await ownerRestaurant(slug);
    const scheduledFor = parseDateTimeLocalInZone(when, rest.timezone);
    if (when && !scheduledFor) invalid('Please enter a valid send time.');

    const result = await startBroadcast(rest.id, campaignId, scheduledFor);
    if (!result.ok) invalid(START_MESSAGES[result.reason]);
    return { started: true as const, scheduled: result.scheduled };
  }
);

export const cancel = form(v.object(broadcast), async ({ slug, campaignId }) => {
  const rest = await ownerRestaurant(slug);
  if (!(await cancelBroadcast(rest.id, campaignId))) {
    invalid('That campaign could not be stopped.');
  }
  return { cancelled: true as const };
});

export const remove = form(v.object(broadcast), async ({ slug, campaignId }) => {
  const rest = await ownerRestaurant(slug);
  if (!(await deleteBroadcast(rest.id, campaignId))) invalid('Only a draft can be deleted.');
  redirect(303, `/dashboard/${rest.slug}/campaigns`);
});

export const test = form(
  v.object({ ...broadcast, to: v.pipe(text, v.toLowerCase()) }),
  async ({ slug, campaignId, to }, issue) => {
    const rest = await ownerRestaurant(slug);
    if (!EMAIL_RE.test(to)) {
      invalid(issue.to('Please enter a valid address to send the test to.'));
    }
    if (!(await sendTestBroadcast(rest.id, campaignId, to, getRequestEvent().url.origin))) {
      invalid("We couldn't send the test just now.");
    }
    return { tested: true as const, to };
  }
);
