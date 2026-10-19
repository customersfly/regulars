import * as v from 'valibot';
import { invalid } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import { CONTACT_EMAIL, CONTACT_MESSAGE_MAX } from '#lib/constants.js';
import { platformNotifyRecipients } from '#lib/server/email/recipients.js';
import { sendEmail } from '#lib/server/email/resend.js';
import { contactMessageEmail } from '#lib/server/email/templates/contact-message.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { toE164 } from '#lib/server/sms/phone.js';
import { EMAIL_RE } from '#lib/server/validation.js';

/**
 * The public contact form, open to anyone: no account, so no authorization.
 * It writes no rows, so a send Resend refuses is a message lost: the failure
 * says so and hands over the address.
 */

const MESSAGE_MIN = 10;
const NAME_MAX = 120;
const FIELD_MAX = 160;

const CONTACT_LOST = `That didn’t send. Please email ${CONTACT_EMAIL} directly. We’d hate to miss you.`;

/** A text field, trimmed; a field missing from the post reads as empty. */
const text = (missing?: string) => v.pipe(v.string(missing), v.trim());

// Every field is checked, so one post reports them all, each named under
// itself in the order the form shows them (an over-long field is never
// blamed on the message).
const message = v.object({
  name: v.pipe(
    text('Please tell us your name.'),
    v.nonEmpty('Please tell us your name.'),
    v.maxLength(NAME_MAX, 'That name is longer than the form takes.')
  ),
  email: v.pipe(
    text('Please enter an email address we can reply to.'),
    v.regex(EMAIL_RE, 'Please enter an email address we can reply to.')
  ),
  restaurant: v.pipe(
    text(),
    v.maxLength(FIELD_MAX, 'That restaurant name is longer than the form takes.')
  ),
  phone: v.pipe(text(), v.maxLength(FIELD_MAX, 'That number is longer than the form takes.')),
  message: v.pipe(
    text('Please write a line or two about what you need.'),
    v.minLength(MESSAGE_MIN, 'Please write a line or two about what you need.'),
    v.maxLength(
      CONTACT_MESSAGE_MAX,
      'That message is longer than the form takes. Please trim it, or email us.'
    )
  ),
  /** The honeypot: people never see it, so anything in it came from a bot. */
  website: v.optional(v.string())
});

type Message = v.InferOutput<typeof message>;

/** The posted honeypot, when something filled it in. */
function honeypot(value: unknown): string | null {
  const website = (value as { website?: unknown } | null)?.website;
  return typeof website === 'string' && website !== '' ? website : null;
}

/**
 * `message`, except that a filled honeypot passes before any field is checked:
 * a refusal of another field would tell a bot which one gave it away.
 */
const screened: Pick<typeof message, '~standard'> = {
  '~standard': {
    ...message['~standard'],
    validate(value) {
      const website = honeypot(value);
      if (website === null) return message['~standard'].validate(value);
      const name = (value as { name?: unknown }).name;
      const caught: Message = {
        name: typeof name === 'string' ? name.trim() : '',
        email: '',
        restaurant: '',
        phone: '',
        message: '',
        website
      };
      return { value: caught };
    }
  }
};

export const sendMessage = form(screened, async (input) => {
  // Answered with success rather than an error a bot could learn from.
  if (input.website) return { sent: true as const, name: input.name };

  // Consumed only after validation, so a mistyped address costs nobody their allowance.
  const email = input.email.toLowerCase();
  const ip = getRequestEvent().getClientAddress();
  const withinIp = await consumeRateLimit(`contact:ip:${ip}`, 5, 3600);
  const withinEmail = await consumeRateLimit(`contact:email:${email}`, 5, 3600);
  const withinGlobal = await consumeRateLimit('contact:global', 300, 86_400);
  if (!withinIp || !withinEmail || !withinGlobal) {
    invalid(`That’s a lot of messages in one go. Try again in an hour, or email ${CONTACT_EMAIL}.`);
  }

  const recipients = platformNotifyRecipients();
  if (recipients.length === 0) {
    // Not silent, unlike the job-health alerts that share this list: a person is waiting.
    console.error('contact: LEAD_NOTIFY_EMAIL is empty, the message has nowhere to go');
    invalid(CONTACT_LOST);
  }

  const alert = contactMessageEmail({
    name: input.name,
    email,
    restaurant: input.restaurant || null,
    // Normalized when it parses; as typed otherwise, since nothing texts it.
    phone: toE164(input.phone) ?? (input.phone || null),
    message: input.message
  });
  // EMAIL_FROM is send-only, so without `replyTo` a reply reaches nobody.
  const sent = await sendEmail(recipients, { ...alert, replyTo: email });
  if (!sent.ok) invalid(CONTACT_LOST);

  return { sent: true as const, name: input.name };
});
