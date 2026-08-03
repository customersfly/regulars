import type { BroadcastInput } from './broadcasts';
import { endOfDayInZone, parseDateTimeLocalInZone } from './time';

/**
 * Parsing and validation for the broadcast composer, shared by the admin and
 * owner routes so the two cannot drift apart on what counts as sendable.
 * Mirrors `restaurant-form.ts`, which does the same job for the two restaurant
 * forms.
 */

export interface BroadcastFormValues {
  name: string;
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

/**
 * Both pickers are wall clocks in the restaurant's zone — `timeZone` is what
 * anchors them, never the server's zone (UTC on workerd) or the browser's.
 * The end date becomes end-of-day there, the same instant a counted expiry
 * (`offerExpiresAt`) would produce, which is also what lets "today" pass the
 * has-already-passed check below.
 */
export function parseBroadcastForm(
  formData: FormData,
  timeZone: string,
  now = new Date()
): ParsedBroadcastForm {
  const values: BroadcastFormValues = {
    name: str(formData, 'name'),
    subject: str(formData, 'subject'),
    body: str(formData, 'body'),
    templateId: str(formData, 'templateId'),
    scheduledFor: str(formData, 'scheduledFor'),
    offerEndsAt: str(formData, 'offerEndsAt')
  };

  const schedule = parseScheduledFor(values.scheduledFor, timeZone);
  const scheduledFor = schedule.scheduledFor;
  const offerEndsAt = endOfDayInZone(values.offerEndsAt, timeZone);

  let message: string | null = null;
  if (!values.name) message = 'Please name this broadcast, so you can find it later.';
  else if (!values.subject) message = 'Please write a subject line.';
  else if (values.subject.length > MAX_SUBJECT) {
    message = `Subject lines must be ${MAX_SUBJECT} characters or fewer.`;
  } else if (!values.body) message = 'Please write the message.';
  else if (values.body.length > MAX_BODY) {
    message = `The message must be ${MAX_BODY} characters or fewer.`;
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
    message = 'An offer end date only applies when the broadcast includes an offer.';
  }

  return {
    values,
    message,
    parsed: {
      name: values.name,
      subject: values.subject,
      body: values.body,
      templateId: values.templateId || null,
      offerEndsAt,
      scheduledFor
    }
  };
}
