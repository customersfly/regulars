import type { BroadcastInput } from './broadcasts';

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

/** A local datetime-local / date value, or null when blank or unparseable. */
function date(value: string): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseBroadcastForm(formData: FormData, now = new Date()): ParsedBroadcastForm {
  const values: BroadcastFormValues = {
    name: str(formData, 'name'),
    subject: str(formData, 'subject'),
    body: str(formData, 'body'),
    templateId: str(formData, 'templateId'),
    scheduledFor: str(formData, 'scheduledFor'),
    offerEndsAt: str(formData, 'offerEndsAt')
  };

  const scheduledFor = date(values.scheduledFor);
  const offerEndsAt = date(values.offerEndsAt);

  let message: string | null = null;
  if (!values.name) message = 'Please name this broadcast, so you can find it later.';
  else if (!values.subject) message = 'Please write a subject line.';
  else if (values.subject.length > MAX_SUBJECT) {
    message = `Subject lines must be ${MAX_SUBJECT} characters or fewer.`;
  } else if (!values.body) message = 'Please write the message.';
  else if (values.body.length > MAX_BODY) {
    message = `The message must be ${MAX_BODY} characters or fewer.`;
  } else if (values.scheduledFor && !scheduledFor) {
    message = 'Please enter a valid send time.';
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
