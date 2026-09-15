import { gsm7, septets } from '$lib/sms';
import { BROADCAST_CHANNELS, type BroadcastChannels, type BroadcastInput } from './broadcasts';
import { sendsEmail, sendsSms } from './sending';
import { smsBodyBudget } from './sms/templates/broadcast';
import { parseDateTimeLocalInZone } from './time';

/** Parsing and validation for the broadcast composer. */

export interface BroadcastFormValues {
  name: string;
  /** 'email' | 'both' | 'sms'. Anything else is read as 'email'. */
  channels: string;
  /** The SMS copy, kept whatever `channels` says (see `BroadcastInput`). */
  smsBody: string;
  subject: string;
  body: string;
  /** '' means an announcement — no offer. */
  templateId: string;
  /** datetime-local, or '' to send now. */
  scheduledFor: string;
}

export interface ParsedBroadcastForm {
  values: BroadcastFormValues;
  /** Null when everything validates. */
  message: string | null;
  parsed: BroadcastInput & { scheduledFor: Date | null };
}

const MAX_BODY = 4_000;
const MAX_SUBJECT = 150;

function str(formData: FormData, key: string): string {
  return (formData.get(key)?.toString() ?? '').trim();
}

/**
 * The schedule field on its own, for the start action, which posts it without
 * the rest of the form. Blank is not an error: it means "send now".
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
  /** The restaurant's zone, which anchors the wall-clock schedule picker. */
  timeZone: string;
  /** Leads every text, so it is part of the budget. */
  restaurantName: string;
  /** The offer templates, so the budget is measured against the selected one's promo code. */
  templates: Array<{ id: string; promoCode: string | null }>;
  /** The offer URL's host, ~35 septets longer on a preview than in production. */
  origin: string;
  now?: Date;
}

/**
 * The schedule picker is a wall clock in the restaurant's zone, never the
 * server's or the browser's. The SMS body is checked against the real
 * send-time budget, which is why this needs the restaurant and the origin.
 */
export function parseBroadcastForm(
  formData: FormData,
  ctx: BroadcastFormContext
): ParsedBroadcastForm {
  const { timeZone, now = new Date() } = ctx;
  const values: BroadcastFormValues = {
    name: str(formData, 'name'),
    channels: str(formData, 'channels'),
    smsBody: str(formData, 'smsBody'),
    subject: str(formData, 'subject'),
    body: str(formData, 'body'),
    templateId: str(formData, 'templateId'),
    scheduledFor: str(formData, 'scheduledFor')
  };

  // Anything unrecognised reads as email: a typo must not start texting a list.
  const channels: BroadcastChannels = BROADCAST_CHANNELS.includes(
    values.channels as BroadcastChannels
  )
    ? (values.channels as BroadcastChannels)
    : 'email';
  const needsEmail = sendsEmail(channels);
  const needsSms = sendsSms(channels);

  const schedule = parseScheduledFor(values.scheduledFor, timeZone);
  const scheduledFor = schedule.scheduledFor;

  // An offer drop spends its link and promo code out of the same 160.
  const smsBudget = smsBodyBudget({
    restaurantName: ctx.restaurantName,
    promoCode: ctx.templates.find((t) => t.id === values.templateId)?.promoCode ?? null,
    origin: ctx.origin,
    hasOffer: Boolean(values.templateId)
  });
  const smsUsed = septets(gsm7(values.smsBody));

  let message: string | null = null;
  if (!values.name) message = 'Please name this campaign, so you can find it later.';
  else if (needsEmail && !values.subject) message = 'Please write a subject line.';
  else if (needsEmail && values.subject.length > MAX_SUBJECT) {
    // Gated on `needsEmail`: a text-only save carries subject and body as
    // hidden inputs, and rejecting a field not on screen strands the owner.
    message = `Subject lines must be ${MAX_SUBJECT} characters or fewer.`;
  } else if (needsEmail && !values.body) message = 'Please write the message.';
  else if (needsEmail && values.body.length > MAX_BODY) {
    message = `The message must be ${MAX_BODY} characters or fewer.`;
  } else if (needsSms && !values.smsBody) {
    message = 'Please write the text message.';
  } else if (needsSms && smsUsed > smsBudget) {
    message = `The text message is ${smsUsed - smsBudget} characters too long. It has to fit one message, including your name, the offer link and code, and the STOP notice.`;
  } else if (schedule.message) {
    message = schedule.message;
  } else if (scheduledFor && scheduledFor <= now) {
    message = 'Please choose a send time in the future.';
  }

  return {
    values,
    message,
    parsed: {
      name: values.name,
      channels,
      smsBody: values.smsBody,
      subject: values.subject,
      body: values.body,
      templateId: values.templateId || null,
      scheduledFor
    }
  };
}
