import { invalid, redirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { gsm7, septets, sendsEmail, sendsSms } from '#lib/sms.js';
import { ownerForm } from '#lib/server/access.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import {
  BROADCAST_CHANNELS,
  cancelBroadcast,
  deleteBroadcast,
  listTemplates,
  NEW,
  saveBroadcast,
  sendTestBroadcast,
  SENDS_PER_DAY,
  smsBudget,
  startBroadcast,
  type BroadcastInput,
  type StartFailure
} from '#lib/server/broadcasts.js';
import { parseDateTimeLocalInZone } from '#lib/server/time.js';
import { EMAIL_RE, text } from '#lib/server/validation.js';

const MAX_BODY = 4_000;
const MAX_SUBJECT = 150;
/** Test emails a restaurant may send in a day: they go to any address, from the sender domain every restaurant shares. */
const TESTS_PER_DAY = 20;

/** The composer's campaign: the page's `[campaignId]`, which every writer scopes by restaurant. */
const campaignId = () => getRequestEvent().params.campaignId ?? '';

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
  const sms = sendsSms(input.channels);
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
  if (sms && !input.smsBody) return 'Please write the text message.';
  if (sms && smsUsed > smsBudget) {
    return `The text message is ${smsUsed - smsBudget} characters too long. It has to fit one message, including your name, the offer link and code, and the STOP notice.`;
  }
  return null;
}

export const save = ownerForm(
  v.object({
    name: text,
    channels: text,
    smsBody: text,
    subject: text,
    body: text,
    templateId: text
  }),
  async (rest, posted) => {
    const input: BroadcastInput = {
      ...posted,
      // Anything unrecognised reads as email: a typo must not start texting a list.
      channels: BROADCAST_CHANNELS.find((c) => c === posted.channels) ?? 'email',
      templateId: posted.templateId || null
    };
    const template = (await listTemplates(rest.id)).find((t) => t.id === input.templateId);
    const budget = smsBudget(
      rest.name,
      getRequestEvent().url.origin,
      input.templateId ? { promoCode: template?.promoCode ?? null } : undefined
    );
    const problem = problemWith(input, budget);
    if (problem) invalid(problem);

    const isNew = campaignId() === NEW;
    const saved = await saveBroadcast(rest.id, input, isNew ? undefined : campaignId());
    if (!saved.ok) invalid('That campaign can no longer be edited.');
    if (isNew) redirect(303, `/dashboard/${rest.slug}/campaigns/${saved.id}`);
    return { saved: true as const };
  }
);

export const start = ownerForm(
  v.object({ scheduledFor: text }),
  async (rest, { scheduledFor: when }) => {
    // A wall clock in the restaurant's zone; blank means "send now".
    const scheduledFor = parseDateTimeLocalInZone(when, rest.timezone);
    if (when && !scheduledFor) invalid('Please enter a valid send time.');

    const result = await startBroadcast(rest.id, campaignId(), scheduledFor);
    if (!result.ok) invalid(START_MESSAGES[result.reason]);
    return { started: true as const, scheduled: result.scheduled };
  }
);

export const cancel = ownerForm(async (rest) => {
  if (!(await cancelBroadcast(rest.id, campaignId()))) {
    invalid('That campaign could not be stopped.');
  }
  return { cancelled: true as const };
});

export const remove = ownerForm(async (rest) => {
  if (!(await deleteBroadcast(rest.id, campaignId()))) invalid('Only a draft can be deleted.');
  redirect(303, `/dashboard/${rest.slug}/campaigns`);
});

export const test = ownerForm(v.object({ to: text }), async (rest, input) => {
  const to = input.to.toLowerCase();
  if (!EMAIL_RE.test(to)) invalid('Please enter a valid address to send the test to.');
  if (!(await consumeRateLimit(`broadcast:${rest.id}:test`, TESTS_PER_DAY, 86_400))) {
    invalid(`That's ${TESTS_PER_DAY} test emails today already. You can send more tomorrow.`);
  }
  if (!(await sendTestBroadcast(rest.id, campaignId(), to, getRequestEvent().url.origin))) {
    invalid("We couldn't send the test just now.");
  }
  return { tested: true as const, to };
});
