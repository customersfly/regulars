import { gsm7, septets } from '$lib/sms';
import { BROADCAST_CHANNELS, type BroadcastChannels, type BroadcastInput } from './broadcasts';
import { sendsEmail, sendsSms } from './sending';
import { smsBodyBudget } from './sms/templates/broadcast';
import { parseDateTimeLocalInZone } from './time';

/** Parsing and validation for the broadcast composer. */

const MAX_BODY = 4_000;
const MAX_SUBJECT = 150;

function str(formData: FormData, key: string): string {
  return (formData.get(key)?.toString() ?? '').trim();
}

/**
 * The start action's schedule field. The picker is a wall clock in the
 * restaurant's zone, never the server's or the browser's. Blank is not an
 * error: it means "send now". A past time is `startBroadcast`'s to refuse.
 */
export function parseScheduledFor(
  value: string,
  timeZone: string
): { scheduledFor: Date | null; message: string | null } {
  const scheduledFor = parseDateTimeLocalInZone(value, timeZone);
  return {
    scheduledFor,
    message: value && !scheduledFor ? 'Please enter a valid send time.' : null
  };
}

/** What the SMS budget needs to know, none of which the form itself carries. */
export interface BroadcastFormContext {
  /** Leads every text, so it is part of the budget. */
  restaurantName: string;
  /** The offer templates, so the budget is measured against the selected one's promo code. */
  templates: Array<{ id: string; promoCode: string | null }>;
  /** The offer URL's host, ~35 septets longer on a preview than in production. */
  origin: string;
}

/**
 * The save action's form. The SMS body is checked against the real send-time
 * budget, which is why this needs the restaurant and the origin.
 */
export function parseBroadcastForm(
  formData: FormData,
  ctx: BroadcastFormContext
): { message: string | null; parsed: BroadcastInput } {
  const parsed: BroadcastInput = {
    name: str(formData, 'name'),
    channels: parseChannels(str(formData, 'channels')),
    smsBody: str(formData, 'smsBody'),
    subject: str(formData, 'subject'),
    body: str(formData, 'body'),
    templateId: str(formData, 'templateId') || null
  };
  const { name, channels, smsBody, subject, body, templateId } = parsed;
  const needsEmail = sendsEmail(channels);
  const needsSms = sendsSms(channels);

  // An offer drop spends its link and promo code out of the same 160.
  const smsBudget = smsBodyBudget({
    restaurantName: ctx.restaurantName,
    promoCode: ctx.templates.find((t) => t.id === templateId)?.promoCode ?? null,
    origin: ctx.origin,
    hasOffer: templateId !== null
  });
  const smsUsed = septets(gsm7(smsBody));

  let message: string | null = null;
  if (!name) message = 'Please name this campaign, so you can find it later.';
  else if (needsEmail && !subject) message = 'Please write a subject line.';
  else if (needsEmail && subject.length > MAX_SUBJECT) {
    // Gated on `needsEmail`: a text-only save carries subject and body as
    // hidden inputs, and rejecting a field not on screen strands the owner.
    message = `Subject lines must be ${MAX_SUBJECT} characters or fewer.`;
  } else if (needsEmail && !body) message = 'Please write the message.';
  else if (needsEmail && body.length > MAX_BODY) {
    message = `The message must be ${MAX_BODY} characters or fewer.`;
  } else if (needsSms && !smsBody) {
    message = 'Please write the text message.';
  } else if (needsSms && smsUsed > smsBudget) {
    message = `The text message is ${smsUsed - smsBudget} characters too long. It has to fit one message, including your name, the offer link and code, and the STOP notice.`;
  }

  return { message, parsed };
}

/** Anything unrecognised reads as email: a typo must not start texting a list. */
function parseChannels(value: string): BroadcastChannels {
  return BROADCAST_CHANNELS.find((c) => c === value) ?? 'email';
}
