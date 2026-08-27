import { gsm7, septets } from '$lib/sms';
import { BROADCAST_CHANNELS, type BroadcastChannels, type BroadcastInput } from './broadcasts';
import { sendsEmail, sendsSms } from './sending';
import { smsBodyBudget } from './sms/templates/broadcast';
import { endOfDayInZone, parseDateTimeLocalInZone } from './time';

/**
 * Parsing and validation for the broadcast composer, shared by the admin and
 * owner routes so the two cannot drift apart on what counts as sendable.
 * Mirrors `restaurant-form.ts`, which does the same job for the two restaurant
 * forms.
 */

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
  /** date, or '' to fall back to the template's expiry. */
  offerEndsAt: string;
}

export interface ParsedBroadcastForm {
  values: BroadcastFormValues;
  /** Null when everything validates. */
  message: string | null;
  parsed: BroadcastInput & { scheduledFor: Date | null };
}

// Long enough for a real promotion, short enough that nobody pastes a
// newsletter into a field that renders as plain paragraphs.
const MAX_BODY = 4_000;
const MAX_SUBJECT = 150;

function str(formData: FormData, key: string): string {
  return (formData.get(key)?.toString() ?? '').trim();
}

/**
 * The schedule field on its own — the start action posts it without the rest
 * of the form. Same parse, same zone rule, same message as `save`, so the two
 * buttons can never drift on what counts as a valid send time. Blank is not
 * an error: it means "send now".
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
  /** The restaurant's zone, which anchors both wall-clock pickers. */
  timeZone: string;
  /** Leads every text, so it is part of the budget. */
  restaurantName: string;
  /**
   * The restaurant's offer templates, so the budget can be measured against
   * the *selected* template's promo code — codes vary in length between
   * templates, so the budget varies per template. An unknown or absent
   * selection is measured code-less, which `saveBroadcast`'s own template
   * check backstops.
   */
  templates: Array<{ id: string; promoCode: string | null }>;
  /** The offer URL's host — ~35 septets longer on a preview than in production. */
  origin: string;
  now?: Date;
}

/**
 * Both pickers are wall clocks in the restaurant's zone — `timeZone` is what
 * anchors them, never the server's zone (UTC on workerd) or the browser's.
 * The end date becomes end-of-day there, the same instant a counted expiry
 * (`offerExpiresAt`) would produce, which is also what lets "today" pass the
 * has-already-passed check below.
 *
 * The SMS body is checked against the real send-time budget rather than a round
 * number, which is why this needs the restaurant and the origin: the same body
 * that fits in production is ~35 septets too long on a preview deployment, and
 * a composer that promised otherwise would produce two-segment messages that
 * bill double.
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
    scheduledFor: str(formData, 'scheduledFor'),
    offerEndsAt: str(formData, 'offerEndsAt')
  };

  // Anything unrecognised reads as email — the conservative direction. A typo
  // in a posted field must not be able to start texting a restaurant's list.
  const channels: BroadcastChannels = BROADCAST_CHANNELS.includes(
    values.channels as BroadcastChannels
  )
    ? (values.channels as BroadcastChannels)
    : 'email';
  const needsEmail = sendsEmail(channels);
  const needsSms = sendsSms(channels);

  const schedule = parseScheduledFor(values.scheduledFor, timeZone);
  const scheduledFor = schedule.scheduledFor;
  const offerEndsAt = endOfDayInZone(values.offerEndsAt, timeZone);

  // Measured against the shape this broadcast will actually send: an offer drop
  // spends its link — and its template's promo code, if it has one — out of the
  // same 160.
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
    // Gated on `needsEmail` like the emptiness check above: a text-only save
    // carries subject and body as hidden inputs so the copy survives a channel
    // switch, and rejecting it over a field that is not on screen strands the
    // owner on an error they cannot see to fix.
    message = `Subject lines must be ${MAX_SUBJECT} characters or fewer.`;
  } else if (needsEmail && !values.body) message = 'Please write the message.';
  else if (needsEmail && values.body.length > MAX_BODY) {
    message = `The message must be ${MAX_BODY} characters or fewer.`;
  } else if (needsSms && !values.smsBody) {
    message = 'Please write the text message.';
  } else if (needsSms && smsUsed > smsBudget) {
    // The number, not just "too long": the owner is trying to fit a sentence
    // into a budget they cannot see the arithmetic of, and "17 too many" is
    // actionable where "too long" is a guessing game.
    message = `The text message is ${smsUsed - smsBudget} characters too long — it has to fit one message, including your name, the offer link and code, and the STOP notice.`;
  } else if (schedule.message) {
    message = schedule.message;
  } else if (scheduledFor && scheduledFor <= now) {
    message = 'Please choose a send time in the future.';
  } else if (values.offerEndsAt && !offerEndsAt) {
    message = 'Please enter a valid offer end date.';
  } else if (offerEndsAt && offerEndsAt <= now) {
    message = 'The offer end date has already passed.';
  } else if (offerEndsAt && !values.templateId) {
    // Otherwise the form silently keeps an end date for an offer it isn't
    // sending, and re-attaching a template later resurrects it.
    message = 'An offer end date only applies when the campaign includes an offer.';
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
      offerEndsAt,
      scheduledFor
    }
  };
}
